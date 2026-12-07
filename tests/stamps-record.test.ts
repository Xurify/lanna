import assert from "node:assert/strict";
import fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { after, test } from "node:test";

const TMP_DATA = fs.mkdtempSync(path.join(os.tmpdir(), "lanna-stamps-"));
process.env.LANNA_DATA_DIR = TMP_DATA;
process.env.LANNA_PROFILE = "slovak";

const { progressSummary, recordLesson } = await import("../src/server/lesson.ts");
const { progressStore } = await import("../src/store/progress.ts");

after(() => fs.rmSync(TMP_DATA, { recursive: true, force: true }));

const rep = (slug: string, verdict: "exact" | "wrong") => ({
	itemId: `${slug}#0`,
	slug,
	kind: "type" as const,
	verdict,
	first: { given: slug, verdict },
	detail: {
		unit: "words",
		lemma: slug,
		gloss: slug,
		sentence: `${slug}.`,
		translation: `${slug}.`,
		answer: slug,
		given: slug,
	},
});

test("recordLesson mints first-step and perfect-1 once, then skips duplicate stamps on subsequent lessons", () => {
	const first = recordLesson(
		{
			unit: "words",
			mode: "lesson",
			reps: ["dom", "pes", "voda", "chlieb", "mesto", "ruka"].map((word) => rep(word, "exact")),
			tz: 0,
		},
		new Date("2026-11-02T09:00:00Z"),
	);
	assert.equal(first.perfect, true);
	assert.deepEqual((first.newStamps ?? []).map((stamp) => stamp.id).sort(), ["first-step", "perfect-1"]);
	assert.deepEqual(progressStore.read().stamps, { "first-step": "2026-11-02", "perfect-1": "2026-11-02" });

	const second = recordLesson(
		{ unit: "words", mode: "lesson", reps: [rep("dom", "exact"), rep("pes", "wrong")], tz: 0 },
		new Date("2026-11-02T10:00:00Z"),
	);
	assert.equal(second.perfect, false);
	assert.equal(second.newStamps, undefined);
});

test("progressSummary derives xpPerHour and dailyGoal from timed days only", () => {
	const progress = progressStore.read();
	progress.days = {
		"2026-11-01": { xp: 100, minutes: 30 },
		"2026-11-02": { xp: 150, minutes: 30 },
		"2026-10-20": { xp: 900 },
	} as never;
	progressStore.write(progress);
	const summary = progressSummary(0, new Date("2026-11-02T20:00:00Z"));
	assert.equal(summary.log.minutes, 60);
	assert.equal(summary.xpPerHour, 250);
	assert.equal(summary.dailyGoal, Math.round(((summary.goal.minutesPerDay / 60) * 250) / 10) * 10);

	progress.days = { "2026-11-02": { xp: 150, minutes: 20 } } as never;
	progressStore.write(progress);
	const thin = progressSummary(0, new Date("2026-11-02T20:00:00Z"));
	assert.equal(thin.xpPerHour, null);
	assert.equal(thin.dailyGoal, Math.round(((thin.goal.minutesPerDay / 60) * 120) / 10) * 10);
});
