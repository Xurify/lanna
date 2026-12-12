import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, describe, test } from "node:test";
import type { MasteryRepInput } from "../src/core/lesson-mastery.ts";

const TMP_DATA = fs.mkdtempSync(path.join(os.tmpdir(), "lanna-lesson-mastery-"));
process.env.LANNA_DATA_DIR = TMP_DATA;
delete process.env.LANNA_PROFILE;

const { computeFlowNudge, computeLessonMastery } = await import("../src/core/lesson-mastery.ts");
const { buildLesson } = await import("../src/core/lesson.ts");
const { loadLexicon } = await import("../src/agent/lexicon.ts");
const { lessonFor, recordLesson, adjustPractice, progressSummary } = await import("../src/server/lesson.ts");
const { progressStore } = await import("../src/store/progress.ts");

after(() => fs.rmSync(TMP_DATA, { recursive: true, force: true }));

function makeRep(
	index: number,
	overrides: {
		verdict?: "exact" | "accents" | "wrong";
		assisted?: boolean;
		again?: boolean;
		trigger?: string;
	} = {},
): MasteryRepInput {
	return {
		item: {
			id: `word#${index}`,
			sentence: `V meste ${index} bývam.`,
			before: "V ",
			answer: `meste${index}`,
			after: " bývam.",
			translation: `I live in town ${index}.`,
			...(overrides.trigger ? { trigger: overrides.trigger } : {}),
			...(overrides.again ? { again: true } : {}),
		},
		verdict: overrides.verdict ?? "exact",
		...(overrides.assisted ? { assisted: true } : {}),
	};
}

describe("computeLessonMastery", () => {
	test("keeps assisted answers separate from independent repairs", () => {
		const repZero = makeRep(0, { verdict: "exact" });
		const repOne = makeRep(1, { verdict: "exact", assisted: true });
		const repTwo = makeRep(2, { verdict: "wrong" });
		const repThree = makeRep(3, { verdict: "wrong" });
		const comebackTwo = makeRep(2, { verdict: "exact", again: true });
		const comebackThree = makeRep(3, { verdict: "wrong", again: true });

		const proof = computeLessonMastery([repZero, repOne, repTwo, repThree, comebackTwo, comebackThree]);
		assert.equal(proof.total, 4);
		assert.equal(proof.firstTryRight, 1);
		assert.equal(proof.endRight, 2);
		assert.equal(proof.assistedCount, 1);
		assert.deepEqual(
			proof.repaired.map((r) => r.id),
			["word#2"],
		);
	});
});

describe("computeFlowNudge", () => {
	test("returns null in the 50%..90% zone and for blitz/focus/short sessions", () => {
		assert.equal(
			computeFlowNudge({
				mode: "lesson",
				unit: "loc",
				stage: "new",
				firstTryRight: 6,
				total: 12,
				missedReps: [],
			}),
			null,
		);
		assert.equal(
			computeFlowNudge({
				mode: "lesson",
				unit: "loc",
				stage: "new",
				firstTryRight: 9,
				total: 10,
				missedReps: [],
			}),
			null,
		);
		assert.equal(
			computeFlowNudge({
				mode: "blitz",
				unit: "loc",
				stage: "new",
				firstTryRight: 2,
				total: 10,
				missedReps: [],
			}),
			null,
		);
		assert.equal(
			computeFlowNudge({
				mode: "lesson",
				focus: "mixups",
				unit: "loc",
				stage: "new",
				firstTryRight: 11,
				total: 12,
				missedReps: [],
			}),
			null,
		);
		assert.equal(
			computeFlowNudge({
				mode: "lesson",
				unit: "loc",
				stage: "new",
				firstTryRight: 1,
				total: 5,
				missedReps: [],
			}),
			null,
		);
	});

	test("returns steep nudge under 50% with deduplicated triggers and easy nudge above 90%", () => {
		const steep = computeFlowNudge({
			mode: "lesson",
			unit: "loc",
			stage: "new",
			firstTryRight: 5,
			total: 12,
			missedReps: [
				makeRep(0, { verdict: "wrong", trigger: "v" }),
				makeRep(1, { verdict: "wrong", trigger: "na" }),
				makeRep(2, { verdict: "wrong", trigger: "v" }),
				makeRep(3, { verdict: "wrong", trigger: "o" }),
			],
		});
		assert.equal(steep?.kind, "steep");
		if (steep?.kind === "steep") {
			assert.equal(steep.accuracyPct, 42);
			assert.deepEqual(steep.triggers, ["v", "na", "o"]);
		}

		const easyNew = computeFlowNudge({
			mode: "lesson",
			unit: "loc",
			stage: "practiced",
			firstTryRight: 11,
			total: 12,
			missedReps: [],
		});
		assert.equal(easyNew?.kind, "easy");
		if (easyNew?.kind === "easy") {
			assert.equal(easyNew.accuracyPct, 92);
			assert.equal(easyNew.canStepUp, true);
		}

		const easyStrong = computeFlowNudge({
			mode: "lesson",
			unit: "loc",
			stage: "strong",
			firstTryRight: 12,
			total: 12,
			missedReps: [],
		});
		assert.equal(easyStrong?.kind, "easy");
		if (easyStrong?.kind === "easy") {
			assert.equal(easyStrong.canStepUp, false);
		}
	});
});

describe("warm-up builder and stage override", () => {
	test("buildLesson warmup produces 6 unmixed reps prioritizing triggers and stage override builds strong", () => {
		const lexicon = loadLexicon();
		assert.ok(lexicon);
		const warmup = buildLesson(lexicon.entries, "loc", { seed: 42, warmup: true, mix: ["acc-fem"] });
		assert.equal(warmup.items.length, 6);
		assert.equal(warmup.items.filter((item) => item.kind === "meaning" || item.kind === "choose").length, 2);
		assert.equal(warmup.items.filter((item) => item.kind === "type").length, 4);
		assert.ok(warmup.items.some((item) => Boolean(item.trigger)));

		progressStore.write({
			xp: 0,
			days: {},
			units: {},
			exams: {},
			recent: [],
		});
		const serverWarmup = lessonFor("loc", 42, { warmup: true });
		assert.equal(serverWarmup.items.length, 6);
		assert.ok(serverWarmup.items.every((item) => !item.mixed));

		const serverStrong = lessonFor("loc", 42, { stage: "strong" });
		assert.equal(serverStrong.stage, "strong");
		assert.ok(serverStrong.items.every((item) => item.kind !== "choose" && item.kind !== "meaning"));
	});
});

test("previews only outstanding sentences and retires the next day check", () => {
	const when = new Date("2026-11-30T12:00:00Z");
	const next = new Date("2026-12-01T12:00:00Z");
	const reps = [makeRep(1, { assisted: true }), makeRep(2, { assisted: true }), makeRep(2, { again: true })].map(
		(r) => ({
			itemId: r.item.id,
			kind: "type" as const,
			slug: "sample",
			detail: { ...r.item, sentence: r.item.before + r.item.answer + r.item.after },
			verdict: r.verdict,
			assisted: r.assisted,
		}),
	);
	const result = recordLesson({ mode: "lesson", unit: "loc", reps, tz: 0 }, when);
	assert.equal(result.summary.recallTomorrow, 1);
	assert.equal(progressSummary(0, next).recallToday?.[0]?.lemma, reps[0]?.detail.answer);
	assert.equal(adjustPractice("recall", 0, next).recallToday, undefined);
});
