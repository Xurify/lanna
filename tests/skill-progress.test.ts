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
			{ ...entry, cardId: "c", elapsedDays: 23.99 / 24 },
			{ ...entry, cardId: "d" },
		],
	});
	assert.deepEqual(weeks[4]!.scores.Vocabulary, { right: 1, total: 3 });
});
test("grammar counts exact unaided first answers and separates accent misses from corrections", () => {
	const first = { verdict: "exact" as const, given: "" };
	const grammar = { kind: "type", unit: "present", first, assisted: false, verdict: "exact" };
	const weeks = skillWeeks(now, 300, {
		...blank,
		lessons: [
			{
				day: today,
				mode: "lesson",
				reps: [
					grammar,
					{ ...grammar, assisted: true, first: { ...first, verdict: "wrong" } },
					{ ...grammar, first: { ...first, verdict: "accents" } },
					{ ...grammar, first: { ...first, verdict: "accents", peeked: true } },
					{ ...grammar, kind: "meaning" },
					{ ...grammar, again: true },
					{ ...grammar, unit: "words" },
					{ ...grammar, first: { ...first, peeked: true } },
					{ ...grammar, assisted: true },
				],
			},
		],
	});
	assert.deepEqual(weeks[4]!.scores.Grammar, { right: 1, total: 4 });
	assert.equal(weeks[4]!.evidence.grammarAccents, 1);
});
test("dictation counts first-play exact out of tracked attempts, splitting help, replay and legacy meaning", () => {
	const listen = { kind: "dictation", unit: "listen", peeked: false, assisted: false, verdict: "exact", replays: 0 };
	const meaning = { ...listen, kind: "meaning" };
	const weeks = skillWeeks(now, 300, {
		...blank,
		lessons: [
			{
				day: today,
				mode: "listen",
				reps: [
					listen,
					{ ...listen, peeked: true, replays: 2 },
					{ ...listen, assisted: true },
					{ ...listen, replays: 1 },
					{ ...listen, replays: 1, verdict: "wrong" },
					{ ...listen, verdict: "accents" },
					{ ...listen, verdict: "wrong" },
					{ ...listen, replays: undefined },
					{ ...listen, peeked: undefined },
					{ ...listen, replays: -1 },
					meaning,
					{ ...meaning, replays: 1 },
					{ ...meaning, peeked: true },
					{ ...meaning, replays: undefined },
				],
			},
			{ day: "2026-12-05", mode: "listen", reps: [meaning] },
			{ day: today, mode: "lesson", reps: [listen] },
		],
	});
	const { evidence, scores } = weeks[4]!;
	assert.deepEqual(scores.Listening, { right: 1, total: 7 });
	assert.deepEqual(evidence.listeningAssisted, { right: 2, total: 2 });
	assert.deepEqual(evidence.listeningReplayed, { right: 1, total: 2 });
	assert.deepEqual(evidence.listeningMeaning, { right: 1, total: 3 });
	assert.equal(percent(weeks[3]!.scores.Listening), null);
	assert.deepEqual(weeks[3]!.evidence.listeningMeaning, { right: 1, total: 1 });
});
test("first reads, first reads with lookups and rereads stay separate even across the chart window", () => {
	const story = { storyId: "a", day: today, tapped: [], correct: 2, total: 3 };
	const weeks = skillWeeks(now, 300, {
		...blank,
		stories: [
			{ ...story, day: "2025-04-05" },
			story,
			{ ...story, storyId: "b", tapped: ["help"] },
			{ ...story, storyId: "b" },
			{ ...story, storyId: "c" },
			{ ...story, storyId: "c", tapped: ["help"], correct: 1 },
			{ ...story, storyId: "d", tapped: ["help"], correct: 0, total: 0 },
		],
	});
	assert.deepEqual(weeks[4]!.scores.Reading, { right: 2, total: 3 });
	const { firstReads, withLookups, rereads } = weeks[4]!.evidence;
	assert.equal(firstReads, 1);
	assert.deepEqual(withLookups, { reads: 2, right: 2, total: 3 });
	assert.deepEqual(rereads, { reads: 3, right: 5, total: 9 });
});
test("speaking time includes unscored modes, preserves fractions and never creates a pronunciation result", () => {
	const weeks = skillWeeks(now, 300, {
		...blank,
		speech: [{ day: "2026-12-05", clear: 1, lines: 3 }],
		days: {
			"2026-12-05": { minutesBy: { speak: 12 } },
			"2026-12-06": { minutesBy: { speak: 0.25 } },
			"2026-12-07": { minutesBy: { speak: -3 } },
			"2026-12-08": { minutesBy: { speak: Number.NaN } },
			"2026-12-09": { minutesBy: { read: 15 } },
			[today]: { minutesBy: { speak: 3.5 } },
			"2026-12-13": { minutesBy: { speak: 10 } },
		},
	});
	assert.equal(weeks[3]!.evidence.speakingMinutes, 12);
	assert.deepEqual(weeks[3]!.scores.Speaking, { right: 1, total: 3 });
	assert.equal(weeks[4]!.evidence.speakingMinutes, 3.75);
	assert.equal(percent(weeks[4]!.scores.Speaking), null);
});
