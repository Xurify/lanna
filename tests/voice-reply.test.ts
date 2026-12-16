import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	ANSWER_PAUSE_MS,
	ANSWER_WAIT_MS,
	answerMove,
	latestReply,
	VOICE_PIECE_MAX_CHARS,
	voicePieces,
} from "../src/core/voice-reply.ts";
import { TUTOR_VOICE, voiceLanguage } from "../src/core/language.ts";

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
			"- Feminine nouns take *-u*, see [the table](https://example.com/t).",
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

	it("never reads a code block that is still open", () => {
		assert.deepEqual(
			voicePieces('Look at this.\n```lanna-widget\n{"kind": "cloze"', false).map((p) => p.text),
			["Look at this."],
		);
	});

	it("cuts a sentence longer than one speech request at a comma or a space", () => {
		const long = Array.from({ length: 160 }, (_, i) => `word${i},`).join(" ");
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

	it("sends after a pause, counted from the later of the last words heard and the last loud sound", () => {
		const heardAt = 4_000;
		assert.equal(answerMove({ now: heardAt + ANSWER_PAUSE_MS - 1, openedAt, heardAt, loudAt: 0 }), "wait");
		assert.equal(answerMove({ now: heardAt + ANSWER_PAUSE_MS + 1, openedAt, heardAt, loudAt: 0 }), "send");
		const loudAt = heardAt + 1_500;
		assert.equal(answerMove({ now: heardAt + ANSWER_PAUSE_MS + 1, openedAt, heardAt, loudAt }), "wait");
	});
});

describe("the tutor's English voice", () => {
	it("is reachable for speech but not offered as a language to learn", () => {
		assert.equal(voiceLanguage("en"), TUTOR_VOICE);
		assert.equal(TUTOR_VOICE.tag, "en-US");
	});
});
