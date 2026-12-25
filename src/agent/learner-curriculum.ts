import {
	activeCourse,
	chapterHasExam,
	curriculumState,
	EXAM_MIN_ITEMS,
	examItems,
	passedExams,
	seedGate,
	type CurriculumState,
	type ChapterGate,
	type ExamResult,
	type LearnerGoal,
	type LexiconEntry,
	type UnitEvidence,
} from "../core/index.ts";
import { loadLexicon } from "./lexicon.ts";

const drawable = new WeakMap<readonly LexiconEntry[], Map<string, boolean>>();

export function hasDrawableExam(chapterId: string): boolean {
	if (!chapterHasExam(chapterId)) return false;
	const entries = loadLexicon()?.entries;
	if (!entries?.length) return false;
	if (!activeCourse()) return true;
	let known = drawable.get(entries);
	if (!known) drawable.set(entries, (known = new Map()));
	let has = known.get(chapterId);
	if (has === undefined) {
		has = (examItems(chapterId, 1, entries)?.items.length ?? 0) >= EXAM_MIN_ITEMS;
		known.set(chapterId, has);
	}
	return has;
}

interface LearnerRecord {
	units: Record<string, UnitEvidence | undefined>;
	goal?: LearnerGoal;
	gate?: ChapterGate;
	exams?: Record<string, ExamResult[]>;
}

export function learnerCurriculum(
	record: LearnerRecord,
	hasExam: (chapterId: string) => boolean = hasDrawableExam,
): CurriculumState {
	const { level = "B2", startChapter } = record.goal ?? {};
	return curriculumState(record.units, level, {
		startChapter,
		gate: record.gate ?? seedGate(record.units, { startChapter }),
		passedExams: passedExams(record.exams ?? {}),
		hasExam,
	});
}
