import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { resolveDictationEngine, sttLanguageFor } from "../src/core/voice-reply.ts";
import { TUTOR_VOICE, voiceLanguage } from "../src/core/language.ts";
import { registerSpeechStopper, stopPageSpeech, stopSpeaking } from "../components/speech-control.ts";
import { availableSttEngines, sttEngine } from "../src/server/stt-engine.ts";
import { elevenLabsVoiceFor, isEdgeVoiceName, ttsVoice } from "../src/server/tts.ts";
import { chatStore } from "../src/store/chats.ts";
import { patchEnv } from "./helpers/globals.ts";

describe("page speech cleanup", () => {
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

describe("speaker selection", () => {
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
