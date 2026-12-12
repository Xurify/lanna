import assert from "node:assert/strict";
import { test } from "node:test";
import { curriculumState, dailyPlan, nextLessonUnit } from "../src/core/curriculum.ts";
import { practiceHistory } from "../src/core/practice-week.ts";
import type { ReviewLogEntry } from "../src/core/review.ts";

const days = ["2026-12-08", "2026-12-09", "2026-12-10"].map((day) => ({ day, minutes: 4.5, lessons: 1 }));
const attempt = (cardId: string, overrides: Partial<ReviewLogEntry> = {}): ReviewLogEntry => ({
	cardId,
	verdict: "exact",
	given: "answer",
	rating: 3,
	elapsedDays: 1,
	reviewedAt: "2026-12-10T09:00:00Z",
	...overrides,
});

test("only the first spaced attempt per card and local day can show independent recall", () => {
	const history = practiceHistory(
		days,
		[
			attempt("good"),
			attempt("good"),
			attempt("hinted", { hints: 1 }),
			attempt("hinted"),
			attempt("choice", { picked: true }),
			attempt("accent", { verdict: "accents" }),
			attempt("miss", { verdict: "wrong" }),
			attempt("miss"),
			attempt("new", { elapsedDays: 0 }),
			attempt("recent", { elapsedDays: 0.999 }),
			attempt("invalid", { reviewedAt: "?" }),
			attempt("outside", { reviewedAt: "2026-12-11T09:00:00Z" }),
		],
		0,
	);
	assert.deepEqual(history.at(-1), { ...days[2], attempts: 5, recalled: 1, recovered: 0, examples: [] });
	assert.equal(history[0]!.attempts, 0);
});

test("an earlier miss counts once on a later independent recall and honors local midnight", () => {
	const history = practiceHistory(
		days,
		[
			attempt("a", { verdict: "wrong", reviewedAt: "2026-12-09T02:00:00Z" }),
			attempt("a", { reviewedAt: "2026-12-10T02:00:00Z" }),
			attempt("a", { reviewedAt: "2026-12-11T02:00:00Z" }),
		],
		300,
		{ a: { lemma: "recovered" } },
	);
	assert.deepEqual(
		history.map((day) => [day.attempts, day.recalled, day.recovered]),
		[
			[1, 0, 0],
			[1, 1, 1],
			[1, 1, 0],
		],
	);
	assert.deepEqual(history[1]!.examples, ["recovered"]);
});

const state = curriculumState({});
const base = {
	state,
	evidence: {},
	next: nextLessonUnit(state),
	dayOfYear: 110,
	minutesPerDay: 30,
	day: { units: {}, reviews: 0, blitz: 0, talks: 0, stories: 0, tutors: 0 },
	review: { due: 0, newLeft: 0, available: false },
	story: "A short story",
};
const ids = (plan: ReturnType<typeof dailyPlan>) => plan.tasks.map((task) => task.id);
test("a short day alternates the four-minute input slot while preserving lesson and review", () => {
	const short = { ...base, minutesPerDay: 9, review: { due: 4, newLeft: 0, available: true } };
	const reading = dailyPlan({ ...short, priorDays: [{ listens: 1, lessons: 2, speaks: 2, fasts: 2 }] });
	const listening = dailyPlan({ ...short, priorDays: [{ reads: 1, lessons: 2, speaks: 2, fasts: 2 }] });
	assert.deepEqual(ids(reading).sort(), ["lesson", "read", "review"]);
	assert.deepEqual(ids(listening).sort(), ["lesson", "listen", "review"]);
	assert.equal(reading.minutes, 9);
	assert.equal(listening.minutes, 9);
	assert.equal(reading.tasks[0]!.id, "read");
	const emptyShelf = dailyPlan({
		...short,
		story: undefined,
		priorDays: [{ reads: 1, lessons: 2, speaks: 2, fasts: 2 }],
	});
	assert.deepEqual(ids(emptyShelf).sort(), ["lesson", "listen", "review"]);
});

test("the daily focus rotates between equally eligible tasks and stays stable on refresh", () => {
	const priorDays = [{ lessons: 2, speaks: 2, fasts: 3 }];
	const today = dailyPlan({ ...base, priorDays });
	assert.deepEqual(today, dailyPlan({ ...base, priorDays }));
	const tomorrow = dailyPlan({ ...base, priorDays, dayOfYear: base.dayOfYear + 1 });
	assert.notEqual(today.tasks[0]!.id, tomorrow.tasks[0]!.id);
	assert.deepEqual(ids(today).sort(), ids(tomorrow).sort());
});

test("a neglected strand can lead while due reviews stay on the plan", () => {
	const priorDays = [{ listens: 1, speaks: 2, lessons: 3 }];
	const plan = dailyPlan({ ...base, priorDays, review: { due: 0, newLeft: 3, available: true } });
	assert.equal(plan.tasks[0]!.id, "fluency");
	assert.match(plan.tasks[0]!.reason!, /Speed/);
	const later = dailyPlan({
		...base,
		priorDays,
		review: { due: 0, newLeft: 3, available: true },
		day: { ...base.day, fasts: 1 },
	});
	assert.deepEqual(ids(later), ids(plan));
	assert.ok(later.tasks[0]!.done);
	const due = dailyPlan({
		...base,
		priorDays,
		review: { due: 4, newLeft: 0, available: true },
		carried: [{ id: "read", from: "2026-12-08" }],
	});
	assert.deepEqual(ids(due).slice(0, 3), ["fluency", "read", "review"]);
});
test("new profiles have a normal plan from day one", () => {
	assert.deepEqual(dailyPlan({ ...base, priorDays: [{}] }), dailyPlan(base));
});
test("a week of short sessions rotates neglected skills without losing due review", () => {
	const priorDays: {
		lessons: number;
		reviews: number;
		listens: number;
		reads: number;
		speaks: number;
		fasts: number;
	}[] = [];
	const leads = new Set<string>();
	for (let i = 0; i < 7; i++) {
		const plan = dailyPlan({
			...base,
			minutesPerDay: 15,
			review: { due: 18, newLeft: 10, available: true },
			priorDays,
			dayOfYear: 331 + i,
		});
		const has = (id: string) => Number(plan.tasks.some((t) => t.id === id));
		assert.ok(plan.minutes <= 15);
		assert.ok(has("review"));
		leads.add(plan.tasks[0]!.id);
		priorDays.push({
			lessons: has("lesson"),
			reviews: 18,
			listens: has("listen"),
			reads: has("read"),
			speaks: has("speak"),
			fasts: has("fluency"),
		});
	}
	assert.ok(leads.size >= 3);
	assert.ok(priorDays.some((d) => d.speaks));
	assert.ok(priorDays.some((d) => d.fasts));
});
