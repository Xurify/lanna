import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, describe, test } from "node:test";
import type { Course } from "../src/core/course.ts";

const TMP_DATA = fs.mkdtempSync(path.join(os.tmpdir(), "lanna-return-ramp-"));
process.env.LANNA_DATA_DIR = TMP_DATA;
delete process.env.LANNA_PROFILE;

const { carriedTasks, missedDaysBefore } = await import("../src/core/carry-over.ts");
const { curriculumState, dailyPlan, nextLessonUnit } = await import("../src/core/curriculum.ts");
const { rampMinutes, resolveReturnRamp } = await import("../src/core/return-ramp.ts");
const { loadLexicon } = await import("../src/agent/lexicon.ts");
const { pickListen } = await import("../src/core/listen.ts");
const { progressStore } = await import("../src/store/progress.ts");
const { reviewStore } = await import("../src/store/review.ts");
const { dismissReturnRamp, progressSummary } = await import("../src/server/lesson.ts");
const { reviewStatus } = await import("../src/server/review.ts");
const { listenFor } = await import("../src/server/listen.ts");
const { knownWords, resolveWord } = await import("../src/server/reading.ts");
const { languageDay } = await import("../src/server/day-plan.ts");

after(() => fs.rmSync(TMP_DATA, { recursive: true, force: true }));

describe("rampMinutes", () => {
	test("returns null below 15 min/day and scales smoothly or geometrically from 15 to 600 min/day", () => {
		assert.equal(rampMinutes(5), null);
		assert.equal(rampMinutes(10), null);
		assert.equal(rampMinutes(14), null);
		assert.deepEqual(rampMinutes(15), [5, 7, 10, 13, 15]);
		assert.deepEqual(rampMinutes(30), [5, 11, 17, 24, 30]);
		assert.deepEqual(rampMinutes(35), [5, 12, 20, 28, 35]);
		assert.deepEqual(rampMinutes(60), [5, 17, 32, 47, 60]);
		assert.deepEqual(rampMinutes(120), [5, 10, 25, 55, 120]);
		assert.deepEqual(rampMinutes(300), [10, 25, 55, 130, 300]);

		for (const goal of [15, 30, 35, 60, 90, 120, 300, 600]) {
			const rungs = rampMinutes(goal);
			assert.ok(rungs && rungs.length === 5, `expected 5 rungs for ${goal}`);
			assert.equal(rungs[4], goal);
			for (let index = 1; index < rungs.length; index++) {
				assert.ok(rungs[index]! > rungs[index - 1]!, `rungs must strictly increase for ${goal}`);
			}
		}
	});
});

describe("resolveReturnRamp", () => {
	test("offers a pace change from first tries and preserves the chosen step across a missed day", () => {
		const today = "2026-11-30";
		const input = {
			today,
			activeDays: [today],
			goalMinutes: 35,
			todayMinutes: 5,
			todayPlanDone: true,
			clearedCarryOver: 0,
		};
		const fresh = resolveReturnRamp({ ...input, accuracy: 0.95 });
		assert.equal(fresh.view?.adjustment, "advance");
		assert.equal(resolveReturnRamp({ ...input, accuracy: 0.4 }).view?.adjustment, "repeat");
		assert.equal(resolveReturnRamp({ ...input, accuracy: 0.75 }).view?.adjustment, undefined);
		assert.equal(resolveReturnRamp({ ...input, accuracy: 0.75, todayMinutes: 3 }).view?.adjustment, "advance");
		const stored = { ...fresh.nextRecord!, completedDays: [], advancedDay: today, extraSteps: 1 };
		const next = resolveReturnRamp({ ...input, stored });
		assert.equal(next.view?.todayMinutes, 12);
		assert.equal(next.view?.todayDone, false);
		const later = { ...input, today: "2026-12-02", todayMinutes: 0, todayPlanDone: false };
		assert.equal(resolveReturnRamp({ ...later, stored }).view?.day, 2);
		assert.equal(
			resolveReturnRamp({ ...later, stored: { ...fresh.nextRecord!, completedDays: [], repeatDay: today } }).view?.day,
			1,
		);
	});
	test("activates on fresh profile and respects dismissal", () => {
		const fresh = resolveReturnRamp({
			stored: undefined,
			activeDays: [],
			today: "2026-11-30",
			goalMinutes: 35,
			todayMinutes: 0,
			todayPlanDone: false,
			clearedCarryOver: 0,
		});
		assert.equal(fresh.view?.reason, "start");
		assert.equal(fresh.view?.day, 1);
		assert.equal(fresh.view?.todayMinutes, 5);
		assert.equal(fresh.view?.fullByDay, "2026-12-04");

		const dismissed = resolveReturnRamp({
			stored: { ...fresh.nextRecord!, dismissedDay: "2026-11-30" },
			activeDays: [],
			today: "2026-11-30",
			goalMinutes: 35,
			todayMinutes: 0,
			todayPlanDone: false,
			clearedCarryOver: 0,
		});
		assert.equal(dismissed.view, null);
	});

	test("triggers on 2+ missed days, progresses Days 1..5, and resets on a new 2+ day gap", () => {
		const oneMissed = resolveReturnRamp({
			stored: undefined,
			activeDays: ["2026-11-28"],
			today: "2026-11-30",
			goalMinutes: 35,
			todayMinutes: 0,
			todayPlanDone: false,
			clearedCarryOver: 0,
		});
		assert.equal(oneMissed.view, null);

		const dayOne = resolveReturnRamp({
			stored: undefined,
			activeDays: ["2026-11-27"],
			today: "2026-11-30",
			goalMinutes: 35,
			todayMinutes: 0,
			todayPlanDone: false,
			clearedCarryOver: 2,
		});
		assert.equal(dayOne.view?.reason, "return");
		assert.equal(dayOne.view?.gapDays, 2);
		assert.equal(dayOne.view?.day, 1);
		assert.equal(dayOne.view?.todayMinutes, 5);
		assert.equal(dayOne.view?.clearedCarryOver, 2);

		const dayOneComplete = resolveReturnRamp({
			stored: dayOne.nextRecord,
			activeDays: ["2026-11-27"],
			today: "2026-11-30",
			goalMinutes: 35,
			todayMinutes: 5,
			todayPlanDone: false,
			clearedCarryOver: 2,
		});
		assert.equal(dayOneComplete.view?.todayDone, true);
		assert.deepEqual(dayOneComplete.nextRecord?.completedDays, ["2026-11-30"]);

		const dayTwo = resolveReturnRamp({
			stored: dayOneComplete.nextRecord,
			activeDays: ["2026-11-27", "2026-11-30"],
			today: "2026-12-01",
			goalMinutes: 35,
			todayMinutes: 12,
			todayPlanDone: false,
			clearedCarryOver: 0,
		});
		assert.equal(dayTwo.view?.day, 2);
		assert.equal(dayTwo.view?.todayMinutes, 12);

		const resetAfterGap = resolveReturnRamp({
			stored: dayTwo.nextRecord,
			activeDays: ["2026-11-27", "2026-11-30", "2026-12-01"],
			today: "2026-12-04",
			goalMinutes: 35,
			todayMinutes: 0,
			todayPlanDone: false,
			clearedCarryOver: 0,
		});
		assert.equal(resetAfterGap.view?.day, 1);
		assert.equal(resetAfterGap.view?.reason, "return");
		assert.equal(resetAfterGap.view?.gapDays, 2);

		const finishedAll = resolveReturnRamp({
			stored: {
				reason: "return",
				startedDay: "2026-11-20",
				gapDays: 3,
				completedDays: ["2026-11-20", "2026-11-21", "2026-11-22", "2026-11-23", "2026-11-24"],
			},
			activeDays: ["2026-11-20", "2026-11-21", "2026-11-22", "2026-11-23", "2026-11-24"],
			today: "2026-11-25",
			goalMinutes: 35,
			todayMinutes: 0,
			todayPlanDone: false,
			clearedCarryOver: 0,
		});
		assert.equal(finishedAll.view, null);
		assert.equal(finishedAll.nextRecord, undefined);
	});

	test("keeps dismissal active for <3 days and clears on a new 2+ day gap", () => {
		const dismissedRecord = {
			reason: "return" as const,
			startedDay: "2026-11-25",
			gapDays: 3,
			completedDays: [],
			dismissedDay: "2026-11-25",
		};
		const nextDay = resolveReturnRamp({
			stored: dismissedRecord,
			activeDays: ["2026-11-21"],
			today: "2026-11-27",
			goalMinutes: 35,
			todayMinutes: 0,
			todayPlanDone: false,
			clearedCarryOver: 0,
		});
		assert.equal(nextDay.view, null);

		const afterNewGap = resolveReturnRamp({
			stored: dismissedRecord,
			activeDays: ["2026-11-21"],
			today: "2026-11-28",
			goalMinutes: 35,
			todayMinutes: 0,
			todayPlanDone: false,
			clearedCarryOver: 0,
		});
		assert.equal(afterNewGap.view?.reason, "return");
		assert.equal(afterNewGap.view?.day, 1);
	});
});

describe("stale carry-over clearing and Day 1 baseline plan", () => {
	test("clears carry-over after 2+ missed days while preserving 0-1 missed day carry-over", () => {
		const oneDayGap = [{ day: "2026-11-28", tasks: [{ id: "read", title: "Read", done: false }] }];
		assert.equal(missedDaysBefore(oneDayGap, "2026-11-30"), 1);
		assert.deepEqual(carriedTasks(oneDayGap, "2026-11-30", new Set()), [
			{ id: "read", title: "Read", from: "2026-11-28" },
		]);

		const twoDayGap = [{ day: "2026-11-27", tasks: [{ id: "read", title: "Read", done: false }] }];
		assert.equal(missedDaysBefore(twoDayGap, "2026-11-30"), 2);
		assert.deepEqual(carriedTasks(twoDayGap, "2026-11-30", new Set()), []);
	});

	test("Day 1 builds baseline review + 5-sentence listen and skips lesson when review is available", () => {
		const state = curriculumState({}, "B2");
		const plan = dailyPlan({
			state,
			evidence: {},
			day: { units: {}, reviews: 0, blitz: 0, talks: 0, stories: 0, tutors: 0 },
			review: { due: 18, newLeft: 10, available: true },
			minutesPerDay: 35,
			next: nextLessonUnit(state),
			dayOfYear: 334,
			ramp: { day: 1, minutes: 5 },
		});
		assert.deepEqual(
			plan.tasks.map((task) => task.id),
			["review", "listen"],
		);
		assert.equal(plan.tasks[0]?.href, "/review?limit=8&mode=baseline");
		assert.equal(plan.tasks[0]?.minutes, 3);
		assert.match(plan.tasks[0]!.line, /8 overdue cards/);
		assert.equal(plan.tasks[1]?.href, "/listen?count=5");
		assert.equal(plan.tasks[1]?.minutes, 2);

		const lexicon = loadLexicon();
		assert.ok(lexicon);
		const known = knownWords(lexicon).known;
		const picked = pickListen(
			lexicon.entries,
			{ resolve: (form) => resolveWord(lexicon, form, known), known },
			{ seed: 7, count: 5 },
		);
		assert.equal(picked.length, 5);
	});
});

describe("server baseline review, listen count, dismissal, and multi-language ramps", () => {
	test("baseline review orders strongest overdue cards first without minting new cards", () => {
		const now = new Date("2026-11-30T12:00:00Z");
		const cards: Record<string, import("../src/core/review.ts").ReviewCard> = {
			weak: {
				id: "dom#0",
				slug: "dom",
				lemma: "dom",
				gloss: "house",
				sentence: "To je náš dom.",
				translation: "That is our house.",
				answer: "dom",
				at: 10,
				state: "review",
				memory: { stability: 2, difficulty: 5 },
				due: "2026-11-20T10:00:00Z",
				reps: 2,
				lapses: 0,
				createdAt: "2026-11-01T10:00:00Z",
			},
			strong: {
				id: "kava#0",
				slug: "kava",
				lemma: "káva",
				gloss: "coffee",
				sentence: "Pijem dobrú kávu.",
				translation: "I drink good coffee.",
				answer: "kávu",
				at: 12,
				state: "review",
				memory: { stability: 24, difficulty: 3 },
				due: "2026-11-29T10:00:00Z",
				reps: 6,
				lapses: 0,
				createdAt: "2026-11-01T10:00:00Z",
			},
		};
		reviewStore.writeCards(cards);
		const status = reviewStatus(now, 0, { mint: true, baseline: true });
		assert.equal(status.next?.card.id, "kava#0");
		assert.equal(Object.keys(reviewStore.readCards()).length, 2);

		const listen = listenFor(123, now, 0, { count: 5 });
		assert.equal(listen.items.length, 5);
	});

	test("progressSummary resolves return ramp, dismisses cleanly, and ramps multi-language profiles independently", () => {
		const now = new Date("2026-11-30T12:00:00Z");
		progressStore.write({
			xp: 120,
			days: {
				"2026-11-25": {
					xp: 40,
					lessons: 1,
					reps: 12,
					reviews: 4,
					minutes: 25,
					planned: [
						{ id: "read", title: "Read", done: false },
						{ id: "speak", title: "Speak", done: false },
					],
				},
			},
			units: {},
			exams: {},
			recent: [],
			goal: { level: "B2", minutesPerDay: 35, onboardedAt: "2026-11-01T10:00:00Z" },
		});

		const summary = progressSummary(0, now);
		assert.equal(summary.returnRamp?.reason, "return");
		assert.equal(summary.returnRamp?.day, 1);
		assert.equal(summary.returnRamp?.clearedCarryOver, 2);
		assert.equal(summary.backlog, 0);

		const dismissed = dismissReturnRamp(0, now);
		assert.equal(dismissed.returnRamp, null);
		assert.equal(dismissed.plan.tasks.length > 2, true);

		const czechDir = path.join(TMP_DATA, "languages", "czech");
		const course: Course = {
			language: "czech",
			code: "cs",
			tag: "cs-CZ",
			version: 1,
			draft: true,
			units: [
				{
					id: "acc",
					kind: "grammar",
					title: "Objects",
					tagline: "What you have",
					rule: "Object takes accusative.",
					glyph: "coffee",
					cat: "Nouns",
					tags: ["accusative"],
				},
			],
			tutors: [],
			goals: [{ id: "can-order", title: "Can order", tagline: "In a café", scene: "cafe" }],
			chapters: [{ id: "cafe", stage: "a1", title: "At the café", tagline: "Objects", units: ["acc", "can-order"] }],
		};
		fs.mkdirSync(czechDir, { recursive: true });
		fs.writeFileSync(path.join(czechDir, "course.json"), JSON.stringify(course));
		fs.writeFileSync(
			path.join(czechDir, "language.json"),
			JSON.stringify({ id: "czech", english: "Czech", endonym: "Čeština", code: "cs", tag: "cs-CZ" }),
		);
		fs.writeFileSync(path.join(czechDir, "lexicon.json"), JSON.stringify({ words: [] }));
		const czechProfile = path.join(TMP_DATA, "profiles", "czech");
		fs.mkdirSync(czechProfile, { recursive: true });
		fs.writeFileSync(
			path.join(czechProfile, "progress.json"),
			JSON.stringify({
				xp: 0,
				days: {},
				units: {},
				exams: {},
				recent: [],
				goal: { level: "A2", minutesPerDay: 20, onboardedAt: "2026-11-30T08:00:00Z" },
			}),
		);
		const day = languageDay(0, now);
		const sk = day.languages.find((entry) => entry.id === "slovak");
		const cs = day.languages.find((entry) => entry.id === "czech");
		assert.equal(sk?.ramp ?? null, null);
		assert.equal(cs?.ramp?.reason, "start");
		assert.equal(cs?.ramp?.todayMinutes, 5);
	});
});
