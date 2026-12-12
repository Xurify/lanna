import assert from "node:assert/strict";
import { test } from "node:test";
import { skillWeeks, percent } from "../src/core/skill-progress.ts";

const now = new Date("2026-12-13T02:00:00Z");
const today = "2026-12-12";
const blank = { reviews: [], speech: [], grammarUnits: new Set(["present"]), stories: [], lessons: [] };

test("compares separate seven-day periods across local midnight and keeps empty results distinct from zero", () => {
	const weeks = skillWeeks(now, 300, {
		...blank,
		speech: [
			{ day: "2026-11-07", clear: 1, lines: 1 },
			{ day: "2026-11-08", clear: 1, lines: 2 },
			{ day: "2026-11-14", clear: 1, lines: 1 },
			{ day: "2026-12-05", clear: 0, lines: 1 },
			{ day: "2026-12-06", clear: 3, lines: 3 },
			{ day: today, clear: 1, lines: 2 },
			{ day: "2026-12-13", clear: 0, lines: 2 },
		],
	});
	assert.equal(weeks.length, 5);
	assert.equal(weeks[0]!.start, "2026-11-08");
	assert.equal(weeks[4]!.end, today);
	assert.deepEqual(
		weeks.map((w) => percent(w.scores.Speaking)),
		[67, null, null, 0, 80],
	);
});
test("one spaced first attempt per local day, no credit for hints or choices", () => {
	const entry = {
		cardId: "a",
		rating: 3 as const,
		verdict: "exact" as const,
		given: "",
		reviewedAt: now.toISOString(),
		elapsedDays: 1,
	};
	const weeks = skillWeeks(now, 300, {
		...blank,
		reviews: [
			{ ...entry, hints: 1 },
			entry,
			{ ...entry, cardId: "b", picked: true },
			{ ...entry, cardId: "c", elapsedDays: 0 },
			{ ...entry, cardId: "d" },
		],
	});
	assert.deepEqual(weeks[4]!.scores.Vocabulary, { right: 1, total: 3 });
});
test("uses the original grammar answer and distinguishes listening replays, transcripts and missing evidence", () => {
	const first = { verdict: "exact" as const, given: "" };
	const grammar = { kind: "type", unit: "present", first, assisted: false, verdict: "exact" };
	const listen = { kind: "meaning", unit: "listen", peeked: false, assisted: false, verdict: "exact", replays: 0 };
	const weeks = skillWeeks(now, 300, {
		...blank,
		lessons: [
			{
				day: today,
				mode: "lesson",
				reps: [
					grammar,
					{ ...grammar, first: { ...first, verdict: "wrong" } },
					{ ...grammar, again: true },
					{ ...grammar, unit: "words" },
					{ ...grammar, first: { ...first, peeked: true } },
					{ ...grammar, assisted: true },
				],
			},
			{
				day: today,
				mode: "listen",
				reps: [
					listen,
					{ ...listen, kind: "dictation" },
					{ ...listen, peeked: true },
					{ ...listen, replays: 1 },
					{ ...listen, verdict: "wrong" },
					{ ...listen, replays: undefined },
				],
			},
		],
	});
	assert.deepEqual(weeks[4]!.scores.Grammar, { right: 1, total: 3 });
	assert.deepEqual(weeks[4]!.scores.Listening, { right: 1, total: 4 });
});
test("grade first reads only, including a prior read outside the chart window", () => {
	const story = { storyId: "a", day: today, tapped: [], correct: 2, total: 3 };
	const weeks = skillWeeks(now, 300, {
		...blank,
		stories: [
			{ ...story, day: "2025-04-05" },
			story,
			{ ...story, storyId: "b", tapped: ["help"] },
			{ ...story, storyId: "b" },
			{ ...story, storyId: "c" },
		],
	});
	assert.deepEqual(weeks[4]!.scores.Reading, { right: 2, total: 3 });
});
