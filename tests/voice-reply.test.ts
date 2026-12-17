import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	ANSWER_PAUSE_MS,
	ANSWER_WAIT_MS,
	answerMove,
	isChatRoute,
	latestReply,
	looksEnglish,
	parseVoiceTurnContext,
	resolveDictationEngine,
	sttLanguageFor,
	VOICE_PIECE_MAX_CHARS,
	voiceAudioRouteReason,
	voicePieces,
	voiceTurnPrompt,
} from "../src/core/voice-reply.ts";
import { TUTOR_VOICE, voiceLanguage } from "../src/core/language.ts";
import { registerSpeechStopper, stopPageSpeech, stopSpeaking } from "../components/speech-control.ts";
import { availableSttEngines, sttEngine } from "../src/server/stt-engine.ts";
import { elevenLabsVoiceFor, isEdgeVoiceName, ttsVoice } from "../src/server/tts.ts";
import { chatStore } from "../src/store/chats.ts";
import { patchEnv } from "./helpers/globals.ts";

const tutor = (text: string) => ({ type: "text", text });

describe("what voice mode reads aloud from a tutor reply", () => {
	it("reads English prose in the tutor's voice and say: spans in the language being learned", () => {
		const pieces = voicePieces("When you meet someone, say `say: Dobrý deň` and smile. Then ask how they are.", true);
		assert.deepEqual(pieces, [
			{ text: "When you meet someone, say", lang: "tutor" },
			{ text: "Dobrý deň", lang: "target" },
			{ text: "and smile.", lang: "tutor" },
			{ text: "Then ask how they are.", lang: "tutor" },
		]);
	});

	it("reads a say-xx: span in the language it names", () => {
		assert.deepEqual(voicePieces("In Czech it is `say-cs: Dobrý den`.", true)[1], { text: "Dobrý den", lang: "cs" });
	});

	it("skips code blocks, diagrams, tables, pictures and links' addresses, and drops markdown marks", () => {
		const reply = [
			"## The **accusative**",
			"```mermaid",
			"graph TD; A-->B",
			"```",
			"| case | ending |",
			"| --- | --- |",
			"> - Feminine nouns take *-u*, see [the table](https://example.com/t).",
			"![sketch](/img/a.png)",
		].join("\n");
		assert.deepEqual(
			voicePieces(reply, true).map((piece) => piece.text),
			["The accusative", "Feminine nouns take -u, see the table."],
		);
	});

	it("holds back the sentence still being written, and keeps the pieces already read in place as it grows", () => {
		const early = voicePieces("Good question. The ending", false);
		assert.deepEqual(early, [{ text: "Good question.", lang: "tutor" }]);
		const later = voicePieces("Good question. The ending is -ou. More", false);
		assert.deepEqual(later.slice(0, early.length), early);
		assert.deepEqual(later[1], { text: "The ending is -ou.", lang: "tutor" });
		assert.equal(voicePieces("Good question. The ending is -ou. More soon.", true).length, 3);
	});

	it('never reads a gloss after a say: span aloud, so no "equals" in the audio', () => {
		const pieces = voicePieces('`say: Ahoj` = "hi". `say: Ako sa máš?` = “How are you?” Tell me.', true);
		assert.deepEqual(pieces, [
			{ text: "Ahoj", lang: "target" },
			{ text: "Ako sa máš?", lang: "target" },
			{ text: "Tell me.", lang: "tutor" },
		]);
	});

	it("reads a voice conversation's plain prose in the target voice and only English sentences in the tutor's", () => {
		const pieces = voicePieces(
			'say: Dobre, futbal je super. Kino is "cinema", the place where you watch films. Ktorý tím máš rád?',
			true,
			"conversation",
		);
		assert.deepEqual(pieces, [
			{ text: "Dobre, futbal je super.", lang: "target" },
			{ text: 'Kino is "cinema", the place where you watch films.', lang: "tutor" },
			{ text: "Ktorý tím máš rád?", lang: "target" },
		]);
		assert.equal(looksEnglish("Ahoj, ako sa máš?"), false);
		assert.equal(looksEnglish("Dobre, to je pravda."), false);
		assert.equal(looksEnglish("What does that mean?"), true);
	});

	it("never reads raw say: markup or partial links while streaming", () => {
		const midSay = voicePieces("First sentence. Say `say: Ahoj. Ako sa", false);
		assert.deepEqual(midSay, [{ text: "First sentence.", lang: "tutor" }]);

		const midLink = voicePieces("First sentence. Read [part one. Part two](https://example.com/a", false);
		assert.deepEqual(midLink, [{ text: "First sentence.", lang: "tutor" }]);

		const closedSay = voicePieces("First sentence. Say `say: Ahoj. Ako sa` to a friend.", true);
		assert.deepEqual(closedSay, [
			{ text: "First sentence.", lang: "tutor" },
			{ text: "Say", lang: "tutor" },
			{ text: "Ahoj. Ako sa", lang: "target" },
			{ text: "to a friend.", lang: "tutor" },
		]);
	});

	it("never reads a code block that is still open", () => {
		assert.deepEqual(
			voicePieces('Look at this.\n```lanna-widget\n{"kind": "cloze"', false).map((piece) => piece.text),
			["Look at this."],
		);
	});

	it("cuts a sentence longer than one speech request at a comma or a space", () => {
		const long = Array.from({ length: 160 }, (_, index) => `word${index},`).join(" ");
		const pieces = voicePieces(long, true);
		assert.ok(pieces.length > 1);
		for (const piece of pieces) assert.ok(piece.text.length <= VOICE_PIECE_MAX_CHARS);
	});
});

describe("which reply voice mode follows", () => {
	it("joins the tutor's text after the learner's last line and counts the learner's lines", () => {
		const reply = latestReply([
			{ role: "user", parts: [tutor("Hi")] },
			{ role: "assistant", parts: [tutor("Old reply.")] },
			{ role: "user", parts: [tutor("Teach me numbers")] },
			{ role: "assistant", parts: [tutor("Jeden."), { type: "tool-pose" }, tutor("Dva.")] },
		]);
		assert.deepEqual(reply, { asked: 2, text: "Jeden.\n\nDva." });
	});

	it("follows a practice session's opening reply before the learner has said anything", () => {
		assert.deepEqual(latestReply([{ role: "assistant", parts: [tutor("First problem.")] }]), {
			asked: 0,
			text: "First problem.",
		});
	});
});

describe("when a spoken answer is sent", () => {
	const openedAt = 1_000;

	it("waits while the learner has said nothing, then closes the microphone", () => {
		assert.equal(answerMove({ now: openedAt + 5_000, openedAt, heardAt: 0, loudAt: 0 }), "wait");
		assert.equal(answerMove({ now: openedAt + ANSWER_WAIT_MS + 1, openedAt, heardAt: 0, loudAt: 0 }), "close");
	});

	it("waits while interim speech is still arriving even near the silence deadline", () => {
		const nearEnd = openedAt + ANSWER_WAIT_MS + 500;
		assert.equal(answerMove({ now: nearEnd, openedAt, heardAt: 0, loudAt: 0, activityAt: nearEnd - 400 }), "wait");
	});

	it("sends after a pause, counted from the later of final words, loud audio and interim speech", () => {
		const heardAt = 4_000;
		assert.equal(answerMove({ now: heardAt + ANSWER_PAUSE_MS - 1, openedAt, heardAt, loudAt: 0 }), "wait");
		assert.equal(answerMove({ now: heardAt + ANSWER_PAUSE_MS + 1, openedAt, heardAt, loudAt: 0 }), "send");
		const loudAt = heardAt + 1_500;
		assert.equal(answerMove({ now: heardAt + ANSWER_PAUSE_MS + 1, openedAt, heardAt, loudAt }), "wait");
		const activityAt = heardAt + 1_500;
		assert.equal(answerMove({ now: heardAt + ANSWER_PAUSE_MS + 1, openedAt, heardAt, loudAt: 0, activityAt }), "wait");
	});
});

describe("route audio rules for persistent voice mode", () => {
	it("pauses on audio-bearing exercise routes and names the exercise", () => {
		assert.equal(voiceAudioRouteReason("/lesson"), "lesson");
		assert.equal(voiceAudioRouteReason("/lesson/unit-1"), "lesson");
		assert.equal(voiceAudioRouteReason("/listen"), "listening");
		assert.equal(voiceAudioRouteReason("/exam"), "exam");
		assert.equal(voiceAudioRouteReason("/speak/live"), "speaking");
		assert.equal(voiceAudioRouteReason("/phonology"), "ear gym");
		assert.equal(voiceAudioRouteReason("/sound"), "sound drill");
		assert.equal(voiceAudioRouteReason("/read"), "reading");
		assert.equal(voiceAudioRouteReason("/review"), "review");
		assert.equal(voiceAudioRouteReason("/watch"), "video");
		assert.equal(voiceAudioRouteReason("/speed"), "speed drill");
		assert.equal(voiceAudioRouteReason("/catch"), "listening");
		assert.equal(voiceAudioRouteReason("/line"), "listening");
		assert.equal(voiceAudioRouteReason("/alarm"), "alarm");
	});

	it("stays active on quiet browsing routes and chat pages", () => {
		for (const route of [
			"/",
			"/curriculum",
			"/progress",
			"/grammar",
			"/words",
			"/words/check",
			"/notes",
			"/mistakes",
			"/milestones",
			"/log",
			"/sources",
			"/tasks",
			"/write",
			"/chat/new",
			"/chat/abc123",
			null,
		]) {
			assert.equal(voiceAudioRouteReason(route), null, `expected quiet route for ${String(route)}`);
		}
	});

	it("recognizes chat routes cleanly", () => {
		assert.equal(isChatRoute("/chat/new"), true);
		assert.equal(isChatRoute("/chat/abc"), true);
		assert.equal(isChatRoute("/grammar"), false);
		assert.equal(isChatRoute(null), false);
	});

	it("keeps voice audio on navigation when speaking and preserves paused replies across page speech cleanup", () => {
		let speaking = true;
		let paused = false;
		let bufferedPieces = 2;
		let audioStops = 0;

		const removeAudio = registerSpeechStopper(() => {
			audioStops += 1;
		});
		const removeVoice = registerSpeechStopper(
			() => {
				if (!paused) {
					speaking = false;
					bufferedPieces = 0;
				}
			},
			() => speaking && !paused,
		);
		try {
			stopPageSpeech();
			assert.equal(speaking, true);
			assert.equal(audioStops, 0);

			paused = true;
			speaking = false;
			stopPageSpeech();
			assert.equal(audioStops, 1);
			assert.equal(bufferedPieces, 2);

			paused = false;
			speaking = true;
			stopSpeaking();
			assert.equal(speaking, false);
			assert.equal(bufferedPieces, 0);
		} finally {
			removeVoice();
			removeAudio();
		}
	});
});

describe("the tutor's English voice", () => {
	it("is reachable for speech but not offered as a language to learn", () => {
		assert.equal(voiceLanguage("en"), TUTOR_VOICE);
		assert.equal(TUTOR_VOICE.tag, "en-US");
	});
});

describe("speech-to-text engine and language selection", () => {
	it("resolves preferred engine honestly and falls back cleanly on auto", () => {
		assert.equal(resolveDictationEngine("auto", ["elevenlabs", "deepgram"]), "deepgram");
		assert.equal(resolveDictationEngine("auto", ["elevenlabs", "groq"]), "elevenlabs");
		assert.equal(resolveDictationEngine("auto", ["groq"]), "groq");
		assert.equal(resolveDictationEngine("auto", []), null);
		assert.equal(resolveDictationEngine("elevenlabs", ["elevenlabs", "deepgram"]), "elevenlabs");
		assert.equal(resolveDictationEngine("elevenlabs", ["deepgram"]), null);
		assert.equal(resolveDictationEngine("groq", ["groq", "deepgram"]), "groq");
	});

	it("maps microphone language mode for ElevenLabs, Groq and Deepgram", () => {
		assert.equal(sttLanguageFor("auto", "sk", "elevenlabs"), "auto");
		assert.equal(sttLanguageFor("auto", "sk", "groq"), "auto");
		assert.equal(sttLanguageFor("auto", "ru", "deepgram"), "multi");
		assert.equal(sttLanguageFor("auto", "sk", "deepgram"), "sk");
		assert.equal(sttLanguageFor("en", "sk", "deepgram"), "en");
		assert.equal(sttLanguageFor("en", "sk", "elevenlabs"), "en");
		assert.equal(sttLanguageFor("target", "et", "elevenlabs"), "et");
	});

	it("detects configured server STT keys and honors preferred engine", () => {
		const restore = patchEnv({
			ELEVENLABS_API_KEY: "test-eleven",
			DEEPGRAM_API_KEY: "test-dg",
			GROQ_API_KEY: undefined,
			LANNA_STT_SCRIPT: undefined,
		});
		try {
			assert.deepEqual(availableSttEngines(), ["elevenlabs", "deepgram"]);
			assert.equal(sttEngine("elevenlabs"), "elevenlabs");
			assert.equal(sttEngine("deepgram"), "deepgram");
			assert.equal(sttEngine("groq"), null);
			assert.equal(sttEngine("auto"), "elevenlabs");
		} finally {
			restore();
		}
	});
});

describe("voice turn prompt and screen context", () => {
	it("parses valid voice turn context and trims overly long screen snippets", () => {
		assert.equal(parseVoiceTurnContext(null), undefined);
		assert.equal(parseVoiceTurnContext({ spoken: false }), undefined);
		assert.deepEqual(parseVoiceTurnContext({ spoken: true }), { spoken: true });
		const longScreen = `Page: Grammar   ${"x".repeat(500)}`;
		const parsed = parseVoiceTurnContext({ spoken: true, screen: longScreen });
		assert.ok(parsed?.screen && parsed.screen.length <= 400);
		assert.ok(!parsed?.screen?.includes("   "));
	});

	it("builds concise spoken instructions and appends screen context when provided", () => {
		const plain = voiceTurnPrompt({ spoken: true });
		assert.match(plain, /a conversation, not a lesson/);
		assert.match(plain, /no `say:` spans/);
		assert.match(plain, /never write `=`/);
		assert.match(plain, /do not correct them/);
		assert.ok(!plain.includes("Currently on the learner's screen"));

		const withScreen = voiceTurnPrompt({ spoken: true, screen: "Page: Grammar (/grammar) — Genitive" });
		assert.match(withScreen, /Currently on the learner's screen: Page: Grammar \(\/grammar\) — Genitive/);
	});
});

describe("ephemeral quick-ask voice sessions", () => {
	it("keeps ephemeral voice chats out of listChats until promoted to Ask", () => {
		const saved = chatStore.createChat("Saved chat", "chat");
		const quick = chatStore.createChat("Quick voice question", "chat", { ephemeral: true });
		try {
			const before = chatStore.listChats().map((entry) => entry.id);
			assert.ok(before.includes(saved.id));
			assert.ok(!before.includes(quick.id));
			assert.equal(chatStore.getChat(quick.id)?.ephemeral, true);

			chatStore.setEphemeral(quick.id, false);
			const after = chatStore.listChats().map((entry) => entry.id);
			assert.ok(after.includes(quick.id));
			assert.equal(chatStore.getChat(quick.id)?.ephemeral, undefined);
		} finally {
			chatStore.deleteChat(saved.id);
			chatStore.deleteChat(quick.id);
		}
	});
});

describe("Lanna Voice speaker selection", () => {
	it("accepts named Edge Neural voices and ElevenLabs voice IDs without cross-leaking", () => {
		assert.equal(isEdgeVoiceName("en-GB-SoniaNeural"), true);
		assert.equal(isEdgeVoiceName("Xb7hH8MSUJpSbSDYk0k2"), false);
		assert.equal(ttsVoice("en-GB-SoniaNeural"), "en-GB-SoniaNeural");
		assert.equal(ttsVoice("JBFqnCBsd6RMkjVDRZzb"), "JBFqnCBsd6RMkjVDRZzb");
		assert.equal(ttsVoice("bad voice!"), "female");

		const restore = patchEnv({ ELEVENLABS_VOICE_ID: undefined, ELEVENLABS_VOICE_ID_EN: undefined });
		try {
			assert.equal(elevenLabsVoiceFor("JBFqnCBsd6RMkjVDRZzb", "en"), "JBFqnCBsd6RMkjVDRZzb");
			assert.equal(elevenLabsVoiceFor("en-GB-SoniaNeural", "en"), "Xb7hH8MSUJpSbSDYk0k2");
		} finally {
			restore();
		}
	});
});
