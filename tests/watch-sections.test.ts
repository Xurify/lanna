import assert from "node:assert/strict";
import { describe, test } from "node:test";
import * as core from "../src/core/watch-sections.ts";
import type { VideoRecord } from "../src/core/watch.ts";

const w = (text: string, extra: Record<string, unknown> = {}) => ({ text, word: true, ...extra });
const sp = { text: " ", word: false };
const dot = { text: ".", word: false };

function line(i: number, words: Array<[string, Record<string, unknown>?]>, en: string) {
	const tokens = words.flatMap(([t, x], k) => (k ? [sp, w(t, x)] : [w(t, x)]));
	tokens.push(dot);
	return { i, start: i * 3, end: i * 3 + 3, sk: tokens.map((t) => t.text).join(""), en, tokens };
}

function video(id = "secsecsec01", trackLang = "sk"): VideoRecord {
	return {
		id,
		lang: "sk",
		url: `https://youtu.be/${id}`,
		title: "V kaviarni",
		durationSec: 30,
		source: { kind: "captions", trackLang, via: "test" },
		level: "A1",
		createdAt: "2026-11-07T08:00:00Z",
		segments: [
			line(0, [["Ahoj"]], "Hi."),
			line(
				1,
				[["Dám"], ["si"], ["kávu", { lemma: "káva", slug: "kava", gloss: "coffee", fresh: true }]],
				"I'll have a coffee.",
			),
			line(2, [["S"], ["mliekom", { lemma: "mlieko", slug: "mlieko", gloss: "milk", fresh: true }]], "With milk."),
			line(3, [["Koľko"], ["to"], ["stojí", { lemma: "stáť", slug: "stat", gloss: "to cost" }]], "How much is it?"),
			line(4, [["Dve"], ["eurá", { lemma: "euro", slug: "euro", gloss: "euro" }]], "Two euros."),
			line(5, [["Ďakujem"]], "Thank you."),
			line(6, [["Dovidenia"]], "Goodbye."),
		],
		questions: [],
		preTeach: [],
		coverage: 0.9,
		wordCount: 14,
		unknownCount: 2,
		usage: { model: "faux:watch", steps: [] },
		translatedBy: "model",
	} as unknown as VideoRecord;
}

const ANSWER = {
	sections: [
		{
			from: 1,
			to: 4,
			title: "Ordering a coffee",
			why: "Ordering and paying in a café.",
			focus: [
				{ line: 1, word: "kávu" },
				{ line: 2, word: "Mliekom" },
				{ line: 3, word: "stoji" },
				{ line: 9, word: "eurá" },
				{ line: 4, word: "eurá" },
			],
		},
	],
};

describe("the model's answer is held against the video", () => {
	test("words must be words of their line, as written; case does not count, accents do", () => {
		const [s] = core.parseSections(JSON.stringify(ANSWER), video());
		assert.ok(s);
		assert.equal(s.title, "Ordering a coffee");
		assert.deepEqual(
			s.focus.map((f) => [f.at, f.word, f.slug]),
			[
				[1, "kávu", "kava"],
				[2, "mliekom", "mlieko"],
				[4, "eurá", "euro"],
			],
		);
	});

	test("too short, out of range and overlapping sections are dropped; a long one is cut", () => {
		const text = `Here: ${JSON.stringify({
			sections: [
				{ from: 0, to: 1, title: "Too short", focus: [{ line: 0, word: "Ahoj" }] },
				{ from: 40, to: 45, title: "Out of range", focus: [] },
				{ from: 1, to: 4, title: "Kept", focus: [{ line: 2, word: "mliekom" }] },
				{ from: 3, to: 6, title: "Overlaps", focus: [{ line: 5, word: "Ďakujem" }] },
				{ from: 2, to: 99, title: "Also overlaps", focus: [{ line: 6, word: "Dovidenia" }] },
			],
		})}`;
		assert.deepEqual(
			core.parseSections(text, video()).map((s) => s.title),
			["Kept"],
		);
		assert.deepEqual(core.parseSections("no json at all", video()), []);
	});

	test("a section with no usable word is dropped", () => {
		assert.deepEqual(
			core.parseSections(
				JSON.stringify({ sections: [{ from: 1, to: 4, title: "x", focus: [{ line: 1, word: "čaj" }] }] }),
				video(),
			),
			[],
		);
	});

	test("the prompt numbers the lines and marks the words not studied", () => {
		const p = core.sectionsPrompt(video(), "A1");
		assert.match(p, /^1\. Dám si \[kávu\]\. — I'll have a coffee\.$/m);
		assert.match(p, /level: A1/);
	});
});

describe("the gaps come from the stored lines", () => {
	test("each focus word is a gap in its line, with the line's English and the word's meaning", () => {
		const [s] = core.parseSections(JSON.stringify(ANSWER), video());
		const reps = core.sectionReps(video(), s!);
		assert.equal(reps.length, 3);
		assert.deepEqual([reps[0]!.before, reps[0]!.answer, reps[0]!.after], ["Dám si ", "kávu", "."]);
		assert.equal(reps[0]!.en, "I'll have a coffee.");
		assert.equal(reps[0]!.gloss, "coffee");
		assert.equal(reps[0]!.id, "secsecsec01:1:4");
	});

	test("grading: case does not count, accents-only is its own verdict; the cue is the first letter", () => {
		assert.equal(core.gradeGap("kávu", "Kávu", "sk-SK"), "exact");
		assert.equal(core.gradeGap("kávu", "kavu", "sk-SK"), "accents");
		assert.equal(core.gradeGap("kávu", "čaj", "sk-SK"), "wrong");
		assert.equal(core.gapCue("kávu"), "k···");
	});
});
