import assert from "node:assert/strict";
import { test } from "node:test";
import {
	DEED_STAMPS,
	longestStreak,
	newStamps,
	nextStamps,
	recentStamps,
	stampCatalog,
	stampCount,
	stampStates,
	type StampEvidence,
} from "../src/core/stamps.ts";

const empty = (): StampEvidence => ({
	lessons: 0,
	streakDays: 0,
	wordsKnown: 0,
	reviews: 0,
	perfectLessons: 0,
	comebacks: 0,
	balancedWeek: false,
	storiesRead: 0,
	scenesSpoken: 0,
	listens: 0,
	bestBlitz: 0,
	hoursDone: 0,
	examsPassed: 0,
	chapters: new Map(),
	stages: new Map(),
});

test("earned stamps keep their recorded date even if the current count later drops", () => {
	assert.deepEqual(stampCatalog(null), [...DEED_STAMPS]);
	const definitions = DEED_STAMPS.filter((stamp) => ["streak-7", "streak-30", "words-50"].includes(stamp.id));
	const states = stampStates(
		definitions,
		{ ...empty(), streakDays: 8, wordsKnown: 20 },
		{ "words-50": "2026-10-01" },
		"2026-11-02",
	);
	const byId = Object.fromEntries(states.map((stamp) => [stamp.id, stamp]));
	assert.equal(byId["streak-7"]!.earned, "2026-11-02");
	assert.equal(byId["streak-7"]!.progress, 1);
	assert.equal(byId["streak-30"]!.earned, null);
	assert.ok(Math.abs(byId["streak-30"]!.progress - 8 / 30) < 1e-9);
	assert.equal(byId["words-50"]!.earned, "2026-10-01");
	assert.equal(byId["words-50"]!.progress, 1);
	assert.equal(stampCount({ id: "chapter:missing", kind: "chapter", name: "Missing", line: "", goal: 1 }, empty()), 0);
});

test("newStamps, nextStamps, and recentStamps compute diffs and ranking order", () => {
	const streakDefs = DEED_STAMPS.filter((stamp) => stamp.kind === "streak");
	const streakStates = stampStates(
		streakDefs,
		{ ...empty(), streakDays: 31 },
		{ "streak-7": "2026-10-20" },
		"2026-11-02",
	);
	assert.deepEqual(
		newStamps(streakStates, { "streak-7": "2026-10-20" }).map((stamp) => stamp.id),
		["streak-30"],
	);

	const nextDefs = DEED_STAMPS.filter((stamp) =>
		["streak-7", "streak-30", "words-50", "words-150", "reviews-100"].includes(stamp.id),
	);
	const nextStateList = stampStates(
		nextDefs,
		{ ...empty(), streakDays: 7, wordsKnown: 45, reviews: 90 },
		{},
		"2026-11-02",
	);
	assert.deepEqual(
		nextStamps(nextStateList, 3).map((stamp) => stamp.id),
		["words-50", "reviews-100", "words-150"],
	);
	assert.equal(
		nextStamps(nextStateList, 10).some((stamp) => stamp.id === "streak-7"),
		false,
	);

	const recentDefs = DEED_STAMPS.filter((stamp) =>
		["first-step", "streak-7", "words-50", "stories-1"].includes(stamp.id),
	);
	const recentStateList = stampStates(
		recentDefs,
		empty(),
		{ "first-step": "2026-10-01", "streak-7": "2026-10-08", "words-50": "2026-10-08", "stories-1": "2026-10-03" },
		"2026-11-02",
	);
	assert.deepEqual(
		recentStamps(recentStateList, 3).map((stamp) => stamp.id),
		["streak-7", "words-50", "stories-1"],
	);
});

test("longestStreak counts consecutive days across month boundaries and ignores invalid keys", () => {
	assert.equal(longestStreak(new Set()), 0);
	assert.equal(longestStreak(new Set(["2026-10-30"])), 1);
	assert.equal(
		longestStreak(new Set(["2026-10-28", "2026-10-29", "2026-10-30", "2026-11-01", "2026-11-02", "junk"])),
		3,
	);
	assert.equal(longestStreak(new Set(["2026-02-27", "2026-02-28", "2026-03-01"])), 3);
	assert.equal(longestStreak(new Set(["2026-11-02", "2026-11-01", "2026-10-31", "2026-10-30"])), 4);
});
