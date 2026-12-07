import assert from "node:assert/strict";
import { describe, test } from "node:test";
import * as core from "../src/core/watch-prep.ts";
import type { VideoRecord } from "../src/core/watch.ts";

const w = (text: string, extra: Record<string, unknown> = {}) => ({ text, word: true, ...extra });
const sp = { text: " ", word: false };
const dot = { text: ".", word: false };

function line(i: number, words: Array<[string, Record<string, unknown>?]>, en: string) {
	const tokens = words.flatMap(([t, x], k) => (k ? [sp, w(t, x)] : [w(t, x)]));
	tokens.push(dot);
	return { i, start: i * 3, end: i * 3 + 3, sk: tokens.map((t) => t.text).join(""), en, tokens };
}

function video(id = "prepprepp01", trackLang = "sk"): VideoRecord {
	return {
		id,
		lang: "sk",
		url: `https://youtu.be/${id}`,
		title: "Od hudby k financiám",
		channel: "Bez extrémov",
		durationSec: 30,
		source: { kind: "auto-captions", trackLang, via: "test" },
		level: "A1",
		createdAt: "2026-11-07T08:00:00Z",
		segments: [
			line(0, [["Ahoj"], ["všetci"]], "Hi everyone."),
			line(
				1,
				[
					["Dnes"],
					["hovoríme"],
					["o"],
					["peniazoch", { lemma: "peniaze", slug: "peniaze", gloss: "money", fresh: true }],
				],
				"Today we talk about money.",
			),
			line(
				2,
				[["Robila"], ["som"], ["hudbu", { lemma: "hudba", slug: "hudba", gloss: "music", fresh: true }]],
				"I made music.",
			),
			line(
				3,
				[
					["Potom"],
					["som"],
					["začala"],
					["počítať", { lemma: "počítať", slug: "pocitat", gloss: "to count", fresh: true }],
					["financie", { lemma: "financie", slug: "financie", gloss: "finances", fresh: true }],
				],
				"Then I started counting finances.",
			),
			line(4, [["Bolo"], ["to"], ["ťažké", { lemma: "ťažký", slug: "tazky", gloss: "hard" }]], "It was hard."),
			line(
				5,
				[["Ale"], ["bavilo", { lemma: "baviť", slug: "bavit", gloss: "to enjoy", fresh: true }], ["ma"], ["to"]],
				"But I enjoyed it.",
			),
			line(
				6,
				[["Ďakujem"], ["za"], ["pozvanie", { lemma: "pozvanie", slug: "pozvanie", gloss: "invitation", fresh: true }]],
				"Thanks for the invitation.",
			),
		],
		questions: [],
		preTeach: [],
		coverage: 0.5,
		wordCount: 24,
		unknownCount: 6,
		usage: { model: "faux:watch", steps: [] },
		translatedBy: "model",
	} as unknown as VideoRecord;
}

const ANSWER = {
	about: "A podcast host talks with a musician who now works in finance.",
	parts: [
		{ from: 0, to: 1, what: "The host opens and names the topic: money." },
		{ from: 2, to: 3, what: "The guest says she made music and then started counting finances." },
		{ from: 4, to: 6, what: "It was hard, but she enjoyed it; she thanks the host." },
	],
	keys: [
		{ line: 1, words: "peniazoch", why: "money" },
		{ line: 3, words: "počítať financie", why: "to count finances" },
		{ line: 3, words: "začala", why: "started" },
		{ line: 5, words: "Bavilo ma", why: "I enjoyed" },
		{ line: 6, words: "pozvanie", why: "invitation" },
		{ line: 9, words: "nič", why: "nothing" },
		{ line: 2, words: "hudbu robila", why: "wrong order" },
		{ line: 4, words: "tazke", why: "accents missing" },
	],
	summary: [
		{ sk: "To je podcast.", en: "This is a podcast." },
		{ sk: "Hovoria o peniazoch.", en: "They talk about money." },
		{ sk: "Ona robila hudbu.", en: "She made music." },
		{ sk: "Teraz počíta financie.", en: "Now she counts finances." },
	],
};

describe("the model's briefing is held against the video", () => {
	test("parts must be real ranges in order that do not overlap, each with a statement", () => {
		const parts = core.parseParts(
			[
				{ from: 4, to: 6, what: "Ending" },
				{ from: 0, to: 1, what: "Opening" },
				{ from: 1, to: 3, what: "Overlaps the opening" },
				{ from: 2, to: 99, what: "Runs past the end" },
				{ from: 40, to: 45, what: "Out of range" },
				{ from: 2, to: 3 },
			],
			video(),
		);
		assert.deepEqual(
			parts.map((p) => [p.from, p.to, p.what]),
			[
				[0, 1, "Opening"],
				[2, 6, "Runs past the end"],
			],
		);
	});

	test("a key is a run of words of its line as written: order and accents count, case does not; one per line", () => {
		const keys = core.parseKeys(ANSWER.keys, video());
		assert.deepEqual(
			keys.map((k) => [k.at, k.text, k.span]),
			[
				[1, "peniazoch", 1],
				[3, "počítať financie", 2],
				[5, "bavilo ma", 2],
				[6, "pozvanie", 1],
			],
		);
		assert.equal(keys[0]!.slug, "peniaze");
		assert.equal(keys[0]!.gloss, "money");
		assert.equal(keys[1]!.slug, undefined, "a phrase carries no one dictionary entry");
		assert.equal(keys[1]!.why, "to count finances");
	});

	test("a phrase does not cross punctuation", () => {
		const tokens = [w("Dobre"), { text: ", ", word: false }, w("ďakujem"), dot];
		assert.equal(core.findSpan(tokens, ["dobre", "ďakujem"]), -1);
		assert.equal(core.findSpan(tokens, ["ďakujem"]), 2);
	});

	test("the whole answer: about, parts, keys and summary; nothing usable is null", () => {
		const p = core.parsePrep(`Here you go:\n${JSON.stringify(ANSWER)}`, video());
		assert.ok(p);
		assert.match(p.about, /podcast host/);
		assert.equal(p.parts.length, 3);
		assert.equal(p.keys.length, 4);
		assert.equal(p.summary.length, 4);
		assert.equal(core.parsePrep("no json", video()), null);
		assert.equal(core.parsePrep(JSON.stringify({ about: "x", parts: [], keys: [], summary: [] }), video()), null);
	});

	test("the prompt numbers the lines, marks the words not studied and names the level", () => {
		const p = core.prepPrompt(video(), "A1");
		assert.match(p, /^1\. Dnes hovoríme o \[peniazoch\]\. — Today we talk about money\.$/m);
		assert.match(p, /level: A1/);
		assert.match(core.prepSystem("Slovak", "A1"), /level A1/);
	});
});

describe("the gaps come from the stored lines", () => {
	test("each key is a gap in its line; a phrase is one gap", () => {
		const keys = core.parseKeys(ANSWER.keys, video());
		const reps = core.prepReps(video(), keys);
		assert.equal(reps.length, 4);
		assert.deepEqual(
			[reps[1]!.before, reps[1]!.answer, reps[1]!.after],
			["Potom som začala ", "počítať financie", "."],
		);
		assert.equal(reps[1]!.gloss, "to count finances");
		assert.equal(reps[0]!.id, "prepprepp01:1:6:key");
		assert.equal(reps[0]!.lemma, "peniaze");
	});
});
