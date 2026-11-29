/**
 * EAR GYM ROUND, SERVER (2026-11-29): the round is rebuilt from its seed,
 * so the target words are the dataset's own. A finished round earns XP,
 * books its minutes to the form strand and logs one rep per pair; the same
 * client id records it once.
 *
 * Runs under an isolated LANNA_DATA_DIR, so every app-module import is dynamic.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { after, test } from "node:test";

const TMP_DATA = fs.mkdtempSync(path.join(os.tmpdir(), "lanna-ear-gym-"));
process.env.LANNA_DATA_DIR = TMP_DATA;
process.env.LANNA_PROFILE = "slovak";

const { earGymXp, EAR_GYM_ROUND } = await import("../src/core/phonology.ts");
const { strandMinutes } = await import("../src/core/strands.ts");
const { earGymTrials, recordEarGym } = await import("../src/server/ear-gym.ts");
const { recordOnce } = await import("../src/server/session-acks.ts");
const { progressStore } = await import("../src/store/progress.ts");
const { readLessonLog } = await import("../src/store/corpus.ts");

after(() => fs.rmSync(TMP_DATA, { recursive: true, force: true }));

const DAY = new Date("2026-11-29T10:00:00Z");
const NEXT_DAY = new Date("2026-11-30T10:00:00Z");

test("the server rebuilds the page's round from the seed, with each target word from its pair", () => {
	const trials = earGymTrials("slovak", "all", 77, 2);
	assert.ok(trials);
	assert.equal(trials.length, EAR_GYM_ROUND);
	for (const { trial, pair } of trials) {
		assert.equal(pair.id, trial.pairId);
		assert.equal(trial.targetWord, trial.targetMember === "a" ? pair.a : pair.b);
		assert.ok(trial.options.some((o) => o.word === trial.targetWord));
	}
	const again = earGymTrials("slovak", "all", 77, 2)!;
	assert.deepEqual(
		again.map((t) => t.trial.targetWord),
		trials.map((t) => t.trial.targetWord),
	);
});

test("no round for an unknown sound or a language without pairs", () => {
	assert.equal(earGymTrials("slovak", "no-such-sound", 1, 0), null);
	assert.equal(earGymTrials("no-language", "all", 1, 0), null);
});

test("a finished round: XP, its minutes in the form strand, one logged rep per pair", () => {
	const trials = earGymTrials("slovak", "all", 5, 0)!;
	const answers = trials.map(({ trial }, i) =>
		i < 2 ? trial.options.find((o) => o.word !== trial.targetWord)!.word : trial.targetWord,
	);
	const out = recordEarGym({ trials, answers, activeMs: 150_000, tz: 0 }, DAY);
	assert.equal(out.total, EAR_GYM_ROUND);
	assert.equal(out.correct, EAR_GYM_ROUND - 2);
	assert.equal(out.xp, earGymXp(EAR_GYM_ROUND - 2, EAR_GYM_ROUND));

	const day = progressStore.read().days["2026-11-29"];
	assert.ok(day);
	assert.equal(day.xp, out.xp);
	assert.equal(day.reps, EAR_GYM_ROUND);
	assert.equal(day.minutesBy?.["ear-gym"], 2.5);
	assert.equal(strandMinutes(day).form, 2.5);
	assert.equal(strandMinutes(day).input, 0, "a discrimination drill is not listening input");

	const entry = readLessonLog().find((e) => e.mode === "ear-gym" && e.at === DAY.toISOString());
	assert.ok(entry, "logged");
	assert.equal(entry.unit, "ear-gym");
	assert.equal(entry.xp, out.xp);
	assert.equal(entry.correct, out.correct);
	assert.equal(entry.total, EAR_GYM_ROUND);
	assert.equal(entry.reps.length, EAR_GYM_ROUND);
	assert.equal(entry.reps[0]!.verdict, "wrong");
	assert.equal(entry.reps[0]!.answer, trials[0]!.trial.targetWord);
	assert.equal(entry.reps[EAR_GYM_ROUND - 1]!.verdict, "exact");
});

test("the same client id records the round once", () => {
	const trials = earGymTrials("slovak", "all", 9, 1)!;
	const answers = trials.map(({ trial }) => trial.targetWord);
	const clientId = "ear-gym-round-once-1";
	const first = recordOnce("ear-gym", clientId, () => recordEarGym({ trials, answers, tz: 0 }, NEXT_DAY));
	const again = recordOnce("ear-gym", clientId, () => recordEarGym({ trials, answers, tz: 0 }, NEXT_DAY));
	assert.deepEqual(again, first);
	assert.equal(first.correct, EAR_GYM_ROUND);
	const entries = readLessonLog().filter((e) => e.mode === "ear-gym" && e.at === NEXT_DAY.toISOString());
	assert.equal(entries.length, 1);
	assert.equal(progressStore.read().days["2026-11-30"]?.reps, EAR_GYM_ROUND);
});
