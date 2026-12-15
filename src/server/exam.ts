import { bestAttempt, examItems, scoreExam, type ExamDraw } from "../core/exam.ts";
import { loadLexicon } from "../agent/lexicon.ts";
import { progressStore, type ExamAttempt } from "../store/progress.ts";

function entries() {
	return loadLexicon()?.entries ?? [];
}

export function examFor(chapterId: string, seed = Date.now()): ExamDraw {
	const draw = examItems(chapterId, seed, entries());
	if (!draw) throw new Error(`no such chapter: ${chapterId}`);
	return draw;
}

interface ExamRecordInput {
	chapterId: string;
	seed: number;
	answers: unknown[];
}

interface ExamRecord {
	attempt: ExamAttempt;
	best: ExamAttempt | null;
	attempts: number;
}

export function recordExam(input: ExamRecordInput, now = new Date()): ExamRecord {
	const draw = examItems(input.chapterId, input.seed, entries());
	if (!draw) throw new Error(`no such chapter: ${input.chapterId}`);
	const score = scoreExam(draw.items, input.answers ?? []);
	const attempt: ExamAttempt = {
		at: now.toISOString(),
		score: score.correct,
		total: score.total,
		passed: score.passed,
		misses: score.misses,
	};
	const p = progressStore.read();
	const attempts = [...(p.exams[input.chapterId] ?? []), attempt];
	p.exams = { ...p.exams, [input.chapterId]: attempts };
	progressStore.write(p);
	return { attempt, best: bestAttempt(attempts), attempts: attempts.length };
}
