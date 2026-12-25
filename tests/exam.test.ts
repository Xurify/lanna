import assert from "node:assert/strict";
import fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { after, describe, it } from "node:test";
import type { ExamAnswer, ExamItem } from "../src/core/exam.ts";

const TMP_DATA = fs.mkdtempSync(path.join(os.tmpdir(), "lanna-exam-"));
process.env.LANNA_DATA_DIR = TMP_DATA;
process.env.LANNA_PROFILE = "slovak";

const { allChapters, curriculumUnit } = await import("../src/core/curriculum.ts");
const {
	EXAM_LENGTH,
	bestAttempt,
	chapterHasExam,
	examAnswerRight,
	examItems,
	examLine,
	examSummaries,
	scoreExam,
	unitsToReview,
} = await import("../src/core/exam.ts");
const { scriptFor } = await import("../src/core/speak-script.ts");
const { loadLexicon } = await import("../src/agent/lexicon.ts");
const { progressStore } = await import("../src/store/progress.ts");
const { reviewStore } = await import("../src/store/review.ts");
const { ExamLocked, examFor, examPage, recordExam } = await import("../src/server/exam.ts");

after(() => {
	fs.rmSync(TMP_DATA, { recursive: true, force: true });
});

const entries = loadLexicon()?.entries ?? [];
const draws = new Map(allChapters().map((chapter) => [chapter.id, examItems(chapter.id, 42, entries)!]));
const rightAnswer = (item: ExamItem): ExamAnswer =>
	item.ask === "type" ? item.answer : item.options!.indexOf(item.answer);
const wrongAnswer = (item: ExamItem): ExamAnswer =>
	item.ask === "type" ? "xyz" : item.options!.findIndex((option) => option !== item.answer);
const answersMissing = (items: readonly ExamItem[], misses: number) =>
	items.map((item, i) => (i < misses ? wrongAnswer(item) : rightAnswer(item)));

describe("the draw", () => {
	it("gives every chapter ten different questions that can be answered", () => {
		for (const [id, { items }] of draws) {
			assert.equal(items.length, EXAM_LENGTH, id);
			assert.equal(new Set(items.map((item) => item.id)).size, EXAM_LENGTH, `${id}: a question is drawn twice`);
			for (const item of items) {
				assert.ok(examAnswerRight(item, rightAnswer(item)), `${id} ${item.id}: the right answer is refused`);
				assert.ok(!examAnswerRight(item, wrongAnswer(item)), `${id} ${item.id}: a wrong answer passes`);
				if (item.ask === "type") continue;
				assert.equal(item.options!.filter((option) => option === item.answer).length, 1, `${id} ${item.id}`);
				assert.equal(new Set(item.options).size, item.options!.length, `${id} ${item.id}: an option repeats`);
			}
		}
	});

	it("mixes words, a pair, a sound to hear, a scene line and typed answers in every chapter", () => {
		for (const [id, { items }] of draws) {
			assert.equal(items.filter((item) => item.step === "pairs").length, 1, `${id}: one pair`);
			assert.equal(items.filter((item) => item.ask === "listen").length, 1, `${id}: one sound`);
			assert.equal(items.filter((item) => item.ask === "reply").length, 1, `${id}: one scene line`);
			assert.ok(items.filter((item) => item.step === "words").length >= 3, `${id}: three words`);
			assert.ok(
				items.some((item) => item.ask === "type"),
				`${id}: something typed`,
			);
		}
	});

	it("draws form questions wherever the chapter drills forms", () => {
		for (const id of ["hello", "cafe", "town", "health", "stories"])
			assert.ok(draws.get(id)!.items.filter((item) => item.step === "forms").length >= 3, id);
	});

	it("never asks a scene line whose other answers are also good Slovak", () => {
		for (const chapter of allChapters()) {
			const scene = curriculumUnit(chapter.units.find((id) => curriculumUnit(id)!.kind === "goal")!)!.scene!;
			assert.ok(scriptFor(scene)!.turns.filter((turn) => turn.exam !== false).length >= 4, scene);
		}
		for (let seed = 1; seed <= 12; seed++) {
			const reply = examItems("cafe", seed, entries)!.items.find((item) => item.ask === "reply")!;
			assert.notEqual(reply.answer, "Nie, ďakujem, to je dosť.");
		}
	});

	it("is the same for the same seed and different for another", () => {
		assert.deepEqual(examItems("cafe", 7, entries), examItems("cafe", 7, entries));
		const ids = (seed: number) => examItems("cafe", seed, entries)!.items.map((item) => item.id);
		assert.notDeepEqual(ids(7), ids(8));
	});

	it("never plays a sentence that holds both twins", () => {
		for (const [id, { items }] of draws) {
			const heard = items.find((item) => item.ask === "listen")!;
			assert.equal(
				heard.before + heard.answer + heard.after,
				heard.sentence.replace(/^./, (c) => (heard.before ? c : heard.answer[0]!)),
				id,
			);
			assert.ok(heard.hint.includes("("), `${id}: the twins carry their meanings for reading instead`);
		}
	});
});

describe("the score", () => {
	const { items } = draws.get("cafe")!;

	it("8 of 10 passes and 7 does not", () => {
		assert.equal(scoreExam(items, answersMissing(items, 2)).passed, true);
		const failed = scoreExam(items, answersMissing(items, 3));
		assert.equal(failed.passed, false);
		assert.deepEqual(
			failed.misses,
			items.slice(0, 3).map((item) => item.id),
		);
	});

	it("counts a skipped, missing, out-of-range or wrong-typed answer as a miss", () => {
		assert.equal(scoreExam(items, []).correct, 0);
		assert.equal(
			scoreExam(
				items,
				items.map(() => null),
			).correct,
			0,
		);
		assert.equal(
			scoreExam(
				items,
				items.map(() => 99),
			).correct,
			0,
		);
		assert.equal(
			scoreExam(
				items,
				items.map(() => ({})),
			).correct,
			0,
		);
	});

	it("takes a typed answer without its accents, and not another form", () => {
		const typed: ExamItem = {
			id: "x",
			ask: "type",
			step: "forms",
			unit: "acc-fem",
			before: "Dám si ",
			after: ".",
			sentence: "Dám si kávu.",
			translation: "I will have a coffee.",
			hint: "káva",
			answer: "kávu",
		};
		assert.ok(examAnswerRight(typed, "kávu"));
		assert.ok(examAnswerRight(typed, " Kavu "));
		assert.ok(!examAnswerRight(typed, "káva"));
	});

	it("names each unit to review once", () => {
		const misses = items.slice(0, 4).map((item) => item.id);
		const units = unitsToReview(items, misses);
		assert.equal(new Set(units).size, units.length);
		assert.deepEqual(new Set(units), new Set(items.slice(0, 4).map((item) => item.unit)));
		assert.deepEqual(unitsToReview(items, []), []);
	});
});

describe("taking an exam", () => {
	const seed = 1234;

	it("refuses a chapter that is not open, and says what opens it", () => {
		assert.throws(() => examFor("town", seed), ExamLocked);
		assert.throws(() => recordExam({ chapterId: "cafe", seed, answers: [] }), ExamLocked);
		assert.deepEqual(examPage("cafe"), { draw: null, locked: "Pass the “Hello” exam to open this chapter" });
		assert.throws(() => examFor("nope", seed), /no such chapter/);
	});

	it("a failed try stays on the record, puts the missed words in Review and opens nothing", () => {
		const { items } = examFor("hello", seed);
		const result = recordExam({ chapterId: "hello", seed, answers: items.map(() => null) });
		assert.equal(result.attempt.passed, false);
		assert.equal(result.opened, null);
		assert.ok(result.queued > 0);
		const inReview = new Set(Object.values(reviewStore.readCards()).map((card) => card.slug));
		for (const item of items) if (item.slug) assert.ok(inReview.has(item.slug), item.slug);
		assert.throws(() => examFor("cafe", seed), ExamLocked);
	});

	it("saving the same try twice counts it once", () => {
		const { items } = examFor("hello", seed);
		const again = recordExam({ chapterId: "hello", seed, answers: items.map(() => null) });
		assert.equal(again.attempts, 1);
		assert.equal(progressStore.read().exams.hello!.length, 1);
	});

	it("a pass opens the next chapter without finishing the units, one chapter at a time", () => {
		const { items } = examFor("hello", seed + 1);
		const result = recordExam({ chapterId: "hello", seed: seed + 1, answers: answersMissing(items, 1) });
		assert.equal(result.attempt.score, 9);
		assert.equal(result.opened, "At the café");
		assert.ok(result.testedOut > 0);
		assert.equal(examFor("cafe", seed).items.length, EXAM_LENGTH);
		assert.throws(() => examFor("town", seed), ExamLocked);
		const today = Object.values(progressStore.read().days)[0]!;
		assert.equal(today.exams, 2);
		assert.equal(today.xp, 18);
	});

	it("a worse try later does not close the chapter again", () => {
		recordExam({ chapterId: "hello", seed: seed + 2, answers: [] });
		assert.ok(examFor("cafe", seed));
	});
});

describe("the exam row", () => {
	const attempt = (at: string, score: number, total = EXAM_LENGTH) => ({
		at,
		score,
		total,
		passed: score / total >= 0.8,
	});

	it("the best try is the highest share, the later one on a tie, across the old eight-question exam", () => {
		const old = attempt("2026-10-30T09:00:00Z", 8, 8);
		assert.deepEqual(bestAttempt([attempt("2026-12-30T10:00:00Z", 9), old]), old);
		assert.equal(
			bestAttempt([attempt("2026-12-01T10:00:00Z", 7), attempt("2026-12-02T10:00:00Z", 7)])!.at,
			"2026-12-02T10:00:00Z",
		);
		assert.equal(bestAttempt([]), null);
	});

	it("every chapter has an exam and a summary; an unknown one has none", () => {
		const summaries = examSummaries({ cafe: [attempt("2026-12-01T10:00:00Z", 6)] });
		assert.deepEqual(
			Object.keys(summaries),
			allChapters().map((chapter) => chapter.id),
		);
		assert.equal(summaries.cafe!.attempts, 1);
		assert.equal(summaries.town!.best, null);
		assert.equal(chapterHasExam("nope"), false);
	});

	it("says what passes and what it opens", () => {
		assert.equal(examLine({ attempts: 0, best: null }, "In town"), "8 of 10 right passes and opens “In town”");
		assert.equal(examLine({ attempts: 0, best: null }), "8 of 10 right passes");
		assert.equal(
			examLine({ attempts: 1, best: attempt("2026-12-01T10:00:00Z", 6) }, "In town"),
			"Best 6 of 10 · 8 of 10 right passes and opens “In town”",
		);
		assert.equal(
			examLine({ attempts: 1, best: attempt("2026-12-01T10:00:00Z", 9) }, "In town"),
			"Passed · best 9 of 10",
		);
	});
});
