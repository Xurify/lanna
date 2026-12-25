import { bestAttempt, examItems, scoreExam, type ExamDraw } from "../core/exam.ts";
import type { ChapterState, CurriculumState } from "../core/curriculum.ts";
import { dayKey } from "../core/review.ts";
import { learnerCurriculum } from "../agent/learner-curriculum.ts";
import { loadLexicon } from "../agent/lexicon.ts";
import { progressStore, type ExamAttempt } from "../store/progress.ts";
import { enqueueWords } from "./review.ts";

export class ExamLocked extends Error {}

function openChapter(state: CurriculumState, chapterId: string): ChapterState {
	const chapter = state.chapters.find((c) => c.id === chapterId);
	if (!chapter) throw new Error(`no such chapter: ${chapterId}`);
	if (!chapter.open) throw new ExamLocked(chapter.needs ?? "This chapter is not open yet");
	return chapter;
}

function draw(chapterId: string, seed: number): ExamDraw {
	return examItems(chapterId, seed, loadLexicon()?.entries ?? [])!;
}

export function examFor(chapterId: string, seed = Date.now()): ExamDraw {
	openChapter(learnerCurriculum(progressStore.read()), chapterId);
	return draw(chapterId, seed);
}

export interface ExamPage {
	draw: ExamDraw | null;
	locked?: string;
	opens?: string;
}

export function examPage(chapterId: string): ExamPage {
	const state = learnerCurriculum(progressStore.read());
	const next = state.chapters[state.chapters.findIndex((c) => c.id === chapterId) + 1];
	const opens = next && !next.open ? next.title : undefined;
	try {
		openChapter(state, chapterId);
		return { draw: draw(chapterId, Date.now()), ...(opens ? { opens } : {}) };
	} catch (error) {
		if (error instanceof ExamLocked) return { draw: null, locked: error.message };
		throw error;
	}
}

interface ExamRecordInput {
	chapterId: string;
	seed: number;
	answers: unknown[];
	tz?: number;
}

export interface ExamRecord {
	attempt: ExamAttempt;
	best: ExamAttempt | null;
	attempts: number;
	opened: string | null;
	testedOut: number;
	queued: number;
}

const sameAttempt = (a: ExamAttempt | undefined, b: ExamAttempt) =>
	!!a && a.seed === b.seed && a.misses.join("\n") === b.misses.join("\n");

export function recordExam(input: ExamRecordInput, now = new Date()): ExamRecord {
	const progress = progressStore.read();
	const before = learnerCurriculum(progress);
	openChapter(before, input.chapterId);
	const { items } = draw(input.chapterId, input.seed);
	if (!items.length) throw new Error("This chapter has no exam yet");
	const score = scoreExam(items, input.answers);
	const attempt: ExamAttempt = {
		at: now.toISOString(),
		score: score.correct,
		total: score.total,
		passed: score.passed,
		misses: score.misses,
		seed: input.seed,
	};
	const earlier = progress.exams[input.chapterId] ?? [];
	if (sameAttempt(earlier.at(-1), attempt))
		return {
			attempt: earlier.at(-1)!,
			best: bestAttempt(earlier),
			attempts: earlier.length,
			opened: null,
			testedOut: 0,
			queued: 0,
		};

	const attempts = [...earlier, attempt];
	progress.exams = { ...progress.exams, [input.chapterId]: attempts };
	const today = (progress.days[dayKey(now, input.tz)] ??= { xp: 0, lessons: 0, reps: 0, reviews: 0 });
	const xp = score.correct * 2;
	today.exams = (today.exams ?? 0) + 1;
	today.xp += xp;
	progress.xp += xp;
	const after = learnerCurriculum(progress);
	progressStore.write(progress);

	const missed = new Set(score.misses);
	const slugs = [...new Set(items.flatMap((item) => (missed.has(item.id) && item.slug ? [item.slug] : [])))];
	const wasOpen = new Set(before.chapters.filter((c) => c.open).map((c) => c.id));
	const skipped = (state: CurriculumState) =>
		state.chapters
			.find((c) => c.id === input.chapterId)!
			.units.filter((u) => u.skippedBy === "exam" && u.kind !== "goal").length;
	return {
		attempt,
		best: bestAttempt(attempts),
		attempts: attempts.length,
		opened: after.chapters.find((c) => c.open && !wasOpen.has(c.id))?.title ?? null,
		testedOut: skipped(after) - skipped(before),
		queued: slugs.length ? enqueueWords(slugs, now).length : 0,
	};
}
