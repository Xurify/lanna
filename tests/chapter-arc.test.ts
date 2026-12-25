import assert from "node:assert/strict";
import fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { after, beforeEach, describe, it } from "node:test";
import type { UnitEvidence } from "../src/core/curriculum.ts";

const TMP_DATA = fs.mkdtempSync(path.join(os.tmpdir(), "lanna-arc-"));
process.env.LANNA_DATA_DIR = TMP_DATA;
process.env.LANNA_PROFILE = "slovak";

const { allChapters, countsTowardChapter, curriculumState, curriculumUnit, dailyPlan, nextLessonUnit, seedGate } =
	await import("../src/core/curriculum.ts");
const { ARC_STEPS, chapterArc, chapterDay, chapterSteps } = await import("../src/core/arc.ts");
const { scriptFor, sceneOptionText } = await import("../src/core/speak-script.ts");
const { speakScene } = await import("../src/core/speak.ts");
const { emptyProgress, progressStore } = await import("../src/store/progress.ts");
const { learnerCurriculum } = await import("../src/agent/learner-curriculum.ts");
const { progressSummary, recordSound } = await import("../src/server/lesson.ts");
const { recordScript } = await import("../src/server/chapter-arc.ts");
const { examFor, recordExam } = await import("../src/server/exam.ts");

after(() => {
	fs.rmSync(TMP_DATA, { recursive: true, force: true });
});

const DONE: UnitEvidence = { lessons: 3, reps: 36, correct: 36 };
const NO_FACTS = { storyRead: false, sceneSpoken: false, examPassed: false, hasExam: true };
const required = (chapter: string) =>
	allChapters()
		.find((c) => c.id === chapter)!
		.units.filter((id) => countsTowardChapter(curriculumUnit(id)!));
const finished = (...chapters: string[]) =>
	Object.fromEntries(chapters.flatMap(required).map((id) => [id, DONE])) as Record<string, UnitEvidence>;
const fresh = { opened: ["hello"], finished: [] };
const openIds = (state: ReturnType<typeof curriculumState>) => state.chapters.filter((c) => c.open).map((c) => c.id);

describe("the seven steps", () => {
	it("every chapter has words, a pair, a scene and a sound of its own, and each unit sits in one step", () => {
		for (const chapter of allChapters()) {
			const arc = chapterArc(chapter.id)!;
			assert.deepEqual(
				arc.map((s) => s.step.id),
				ARC_STEPS.map((s) => s.id),
			);
			assert.deepEqual(arc.flatMap((s) => s.units).sort(), [...chapter.units].sort());
			const units = (id: string) => arc.find((s) => s.step.id === id)!.units;
			assert.equal(units("pairs").length, 1, `${chapter.id}: pairs`);
			assert.equal(units("sound").length, 1, `${chapter.id}: sound`);
			assert.equal(units("scene").length, 1, `${chapter.id}: scene`);
			const scene = curriculumUnit(units("scene")[0]!)!.scene!;
			assert.ok(speakScene(scene), `${chapter.id}: ${scene} can be spoken`);
			assert.ok(scriptFor(scene), `${chapter.id}: ${scene} has a script`);
		}
	});

	it("each scene line offers three different answers, one right, and says why the others are not", () => {
		for (const id of ["news", "flat", "film"])
			for (const { options, tutor } of scriptFor(id)!.turns) {
				assert.ok(tutor.en);
				assert.equal(options.length, 3);
				assert.equal(new Set(options.map(sceneOptionText)).size, 3);
				assert.equal(options.filter((option) => option.correct).length, 1);
				for (const option of options) if (!option.correct) assert.ok(option.why, `${id}: ${sceneOptionText(option)}`);
			}
	});

	it("moves from one step to the next, whatever order they are done in", () => {
		const status = (evidence: Record<string, UnitEvidence>, facts = NO_FACTS) =>
			Object.fromEntries(
				chapterSteps(curriculumState(evidence, "B2", { gate: fresh }).chapters[0]!, facts).map((s) => [s.id, s.status]),
			);
		assert.deepEqual(status({}), {
			story: "now",
			words: "ahead",
			forms: "ahead",
			pairs: "ahead",
			scene: "ahead",
			sound: "ahead",
			exam: "ahead",
		});
		const pairsFirst = status({ "pairs-hello": DONE }, { ...NO_FACTS, storyRead: true });
		assert.equal(pairsFirst.pairs, "done");
		assert.equal(pairsFirst.words, "now");
		const all = status(
			{ ...finished("hello"), "slovensky-uvod": { lessons: 1, reps: 3, correct: 3 } },
			{ ...NO_FACTS, storyRead: true, sceneSpoken: true },
		);
		assert.equal(all.exam, "now");
		assert.ok(Object.entries(all).every(([id, value]) => id === "exam" || value === "done"));
	});

	it("a passed chapter has no next step left to push", () => {
		const hello = curriculumState({}, "B2", { gate: fresh, passedExams: new Set(["hello"]) }).chapters[0]!;
		const steps = chapterSteps(hello, { ...NO_FACTS, examPassed: true });
		assert.equal(steps.find((step) => step.id === "story")!.status, "ahead");
		assert.ok(steps.every((step) => step.status !== "now"));
	});

	it("a closed chapter shows its steps as locked, and a chapter without an exam has six", () => {
		const cafe = curriculumState({}, "B2", { gate: fresh }).chapters[1]!;
		assert.ok(chapterSteps(cafe, NO_FACTS).every((step) => step.status === "locked"));
		assert.equal(chapterSteps(cafe, { ...NO_FACTS, hasExam: false }).length, 6);
	});
});

describe("the gate", () => {
	it("finishing every unit does not open the next chapter; passing the exam does", () => {
		const evidence = finished("hello");
		const before = curriculumState(evidence, "B2", { gate: fresh });
		assert.deepEqual(openIds(before), ["hello"]);
		assert.equal(before.current, "hello");
		assert.equal(before.chapters[1]!.needs, "Pass the “Hello” exam to open this chapter");
		assert.equal(before.chapters[2]!.needs, "Opens after “At the café”");
		const after = curriculumState(evidence, "B2", { gate: fresh, passedExams: new Set(["hello"]) });
		assert.deepEqual(openIds(after), ["hello", "cafe"]);
		assert.equal(after.current, "cafe");
	});

	it("skipping ahead marks what was left as tested out and keeps it open for practice", () => {
		const state = curriculumState({ words: DONE }, "B2", { gate: fresh, passedExams: new Set(["hello"]) });
		const units = Object.fromEntries(state.chapters[0]!.units.map((u) => [u.id, u]));
		assert.equal(units.words!.status, "done");
		assert.equal(units.present!.status, "skipped");
		assert.equal(units.present!.skippedBy, "exam");
		assert.equal(units["slovensky-uvod"]!.status, "open", "a sound is practice, not knowledge");
		assert.ok(state.chapters[0]!.done);
	});

	it("an exam passed further on does not open the chapters between", () => {
		const state = curriculumState({}, "B2", { gate: fresh, passedExams: new Set(["family"]) });
		assert.deepEqual(openIds(state), ["hello"]);
	});

	it("a chapter whose exam cannot be drawn opens the next one by its units", () => {
		const gate = { gate: fresh, hasExam: () => false };
		assert.deepEqual(openIds(curriculumState({}, "B2", gate)), ["hello"]);
		assert.deepEqual(openIds(curriculumState(finished("hello"), "B2", gate)), ["hello", "cafe"]);
	});

	it("a learner from before the gate keeps every chapter they had open", () => {
		const evidence = finished("hello", "cafe");
		for (const id of ["pairs-hello", "pairs-cafe"]) delete evidence[id];
		const gate = seedGate(evidence);
		assert.deepEqual(gate, { opened: ["hello", "cafe", "town"], finished: ["hello", "cafe"] });
		const state = curriculumState(evidence, "B2", { gate });
		assert.deepEqual(openIds(state), ["hello", "cafe", "town"]);
		assert.equal(state.current, "town");
		const goal = state.chapters[0]!.units.find((u) => u.kind === "goal")!;
		assert.equal(goal.status, "done", "a reached goal stays reached");
	});

	it("placement opens everything below its chapter, exams or not", () => {
		const state = curriculumState({}, "B2", { startChapter: "health", gate: fresh });
		assert.equal(state.current, "health");
		assert.ok(state.chapters.find((c) => c.id === "health")!.open);
		assert.equal(state.chapters[0]!.units[0]!.skippedBy, "placement");
	});

	it("the next lesson follows the chapter: forms, then words, then the pair", () => {
		const evidence = finished("hello");
		const nextWithout = (...left: string[]) => {
			const some = Object.fromEntries(Object.entries(evidence).filter(([id]) => !left.includes(id)));
			return nextLessonUnit(curriculumState(some, "B2", { gate: fresh }));
		};
		assert.equal(nextWithout("present", "lx-greetings", "pairs-hello"), "present");
		assert.equal(nextWithout("lx-greetings", "pairs-hello"), "lx-greetings");
		assert.equal(nextWithout("pairs-hello"), "pairs-hello");
	});
});

describe("the day of the chapter", () => {
	const chapter = curriculumState({}, "B2").chapters[0]!;
	const day = (days: Record<string, { units?: Record<string, number> }>, today: string) =>
		chapterDay(chapter, days, new Set(Object.keys(days)), today);

	it("counts practice days from the first unit of the chapter, today included", () => {
		assert.equal(day({}, "2026-12-25"), 1);
		const days = {
			"2026-12-10": { units: { "acc-fem": 1 } },
			"2026-12-20": { units: { words: 1 } },
			"2026-12-22": {},
		};
		assert.equal(day(days, "2026-12-25"), 3);
		assert.equal(day(days, "2026-12-20"), 1);
	});
});

describe("Today", () => {
	const now = new Date("2026-12-25T10:00:00Z");
	const nextDay = new Date("2026-12-26T10:00:00Z");

	beforeEach(() => {
		progressStore.write({ ...emptyProgress(), goal: { level: "B2", minutesPerDay: 60 } });
	});

	const task = (id: string, at = now) => progressSummary(0, at).plan.tasks.find((t) => t.id === id);

	it("names the step and the chapter on each task that belongs to one", () => {
		const summary = progressSummary(0, now);
		assert.equal(summary.chapterDay, 1);
		const lesson = summary.plan.tasks.find((t) => t.id === "lesson")!;
		assert.match(lesson.reason ?? "", /^Step 3 of 7 in “Hello”$/);
		assert.equal(task("fluency")!.href, "/sound?id=slovensky-uvod");
		assert.equal(task("exam"), undefined);
	});

	it("a finished sound ticks the task and the step", () => {
		recordSound("slovensky-uvod", 2, 3, 60_000, 0, now);
		assert.equal(task("fluency")!.done, true);
		const { curriculum, arc } = progressSummary(0, now);
		assert.equal(chapterSteps(curriculum.chapters[0]!, arc.hello!).find((s) => s.id === "sound")!.status, "done");
	});

	it("a scene walked through step by step counts for its first chapter", () => {
		recordScript("cafe", now);
		const { arc } = progressSummary(0, now);
		assert.equal(arc.cafe!.sceneSpoken, true);
		assert.equal(arc.hello!.sceneSpoken, false);
	});

	it("offers the exam when the units are done, ahead of everything else, then moves on after a pass", () => {
		const progress = progressStore.read();
		progress.gate = fresh;
		for (const [id, evidence] of Object.entries(finished("hello"))) progress.units[id] = { ...evidence };
		progressStore.write(progress);
		const { plan } = progressSummary(0, now);
		assert.equal(plan.tasks[0]!.id, "exam");
		assert.equal(plan.tasks[0]!.title, "Exam: Hello");
		assert.match(plan.tasks[0]!.line, /opens “At the café”/);
		assert.equal(
			plan.tasks.some((t) => t.id === "lesson"),
			false,
			"no lesson from an old chapter fills the slot",
		);

		const { items } = examFor("hello", 5);
		recordExam(
			{
				chapterId: "hello",
				seed: 5,
				tz: 0,
				answers: items.map((item) => (item.ask === "type" ? item.answer : item.options!.indexOf(item.answer))),
			},
			now,
		);
		const passed = progressSummary(0, now);
		assert.equal(passed.curriculum.current, "cafe");
		assert.equal(passed.plan.tasks.find((t) => t.id === "exam")!.done, true);
		assert.equal(passed.plan.tasks.find((t) => t.id === "lesson")!.unit, "acc-fem");
		assert.equal(task("exam", nextDay), undefined);
	});

	it("keeps the gate it seeded, so work done later cannot open a chapter by itself", () => {
		progressSummary(0, now);
		assert.deepEqual(progressStore.read().gate, fresh);
		const progress = progressStore.read();
		for (const [id, evidence] of Object.entries(finished("hello"))) progress.units[id] = { ...evidence };
		progressStore.write(progress);
		assert.deepEqual(openIds(learnerCurriculum(progressStore.read())), ["hello"]);
	});

	it("fits the exam into a short day", () => {
		const state = curriculumState(finished("hello"), "B2", { gate: fresh });
		const plan = dailyPlan({
			state,
			exam: { chapter: "hello", title: "Hello", done: false, opens: "At the café" },
			evidence: {},
			day: { units: {}, reviews: 0, blitz: 0, talks: 0, stories: 0, tutors: 0 },
			review: { due: 0, newLeft: 0, available: false },
			minutesPerDay: 5,
			next: nextLessonUnit(state),
			dayOfYear: 10,
		});
		assert.deepEqual(
			plan.tasks.map((t) => t.id),
			["exam"],
		);
	});
});
