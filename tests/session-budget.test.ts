import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, describe, test } from "node:test";
import type { Course } from "../src/core/course.ts";

const TMP_DATA = fs.mkdtempSync(path.join(os.tmpdir(), "lanna-daily-budget-"));
process.env.LANNA_DATA_DIR = TMP_DATA;
delete process.env.LANNA_PROFILE;

const { carriedTasks, missedDaysBefore } = await import("../src/core/carry-over.ts");
const { curriculumState, dailyPlan, nextLessonUnit } = await import("../src/core/curriculum.ts");
const { loadLexicon } = await import("../src/agent/lexicon.ts");
const { pickListen } = await import("../src/core/listen.ts");
const { progressStore } = await import("../src/store/progress.ts");
const { reviewStore } = await import("../src/store/review.ts");
const { progressSummary } = await import("../src/server/lesson.ts");
const { reviewStatus } = await import("../src/server/review.ts");
const { listenFor } = await import("../src/server/listen.ts");
const { knownWords, resolveWord } = await import("../src/server/reading.ts");
const { languageDay, setLanguageMinutes } = await import("../src/server/day-plan.ts");

after(() => fs.rmSync(TMP_DATA, { recursive: true, force: true }));

describe("daily budget and stale plans", () => {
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

	test("a five-minute session reserves review time and fits a lesson", () => {
		const state = curriculumState({}, "B2");
		const plan = dailyPlan({
			state,
			evidence: {},
			day: { units: {}, reviews: 0, blitz: 0, talks: 0, stories: 0, tutors: 0 },
			review: { due: 18, newLeft: 10, available: true },
			minutesPerDay: 5,
			next: nextLessonUnit(state),
			dayOfYear: 334,
		});
		assert.deepEqual(
			plan.tasks.map((task) => task.id),
			["review", "lesson"],
		);
		assert.equal(plan.minutes, 5);
		assert.equal(plan.tasks[0]?.href, "/review?limit=8");
		assert.match(plan.tasks[0]!.line, /8 of 18/);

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

describe("review, listen and independent daily goals", () => {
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

	test("a break clears stale tasks and preserves the full goal and due cards for each language", () => {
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
		assert.equal(summary.backlog, 0);
		assert.equal(summary.sessionMinutes, 35);
		assert.ok(summary.plan.tasks.some((t) => t.id === "review"));
		assert.ok(summary.plan.tasks.length > 2);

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
		assert.equal(sk?.minutes, 35);
		assert.equal(cs?.minutes, 20);
		assert.ok(cs?.tasks.some((t) => t.id === "lesson"));
	});

	test("time spent outside the plan can finish a short session without crediting unfinished tasks", () => {
		const now = new Date("2026-11-30T12:00:00Z");
		setLanguageMinutes({ slovak: 5 }, 0, now, "today");
		const record = progressStore.read();
		record.days["2026-11-30"]!.minutes = 5;
		progressStore.write(record);
		const summary = progressSummary(0, now);
		assert.equal(summary.sessionMinutes, 5);
		assert.equal(summary.goal.minutesPerDay, 35);
		assert.deepEqual(summary.plan.tasks, []);
		assert.equal(summary.plan.done, 0);
		assert.ok(
			setLanguageMinutes({ slovak: 5 }, 0, now, "reset").languages.find((l) => l.id === "slovak")!.tasks.length,
		);
	});
});
