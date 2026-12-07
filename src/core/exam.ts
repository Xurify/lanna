import { allChapters } from "./curriculum.ts";
import { chapterArc } from "./arc.ts";
import {
	buildItem,
	glossesOf,
	buildPairsLesson,
	candidatesFor,
	rng,
	shuffle,
	unitInfo,
	type Candidate,
	type LessonItem,
	type UnitId,
} from "./lesson.ts";
import { foldDiacritics } from "./language.ts";
import { entryLemma, type LexiconEntry } from "./review.ts";

export const EXAM_LENGTH = 8;
export const EXAM_PASS_MARK = 0.8;

export interface ExamDraw {
	chapter: string;
	seed: number;
	items: LessonItem[];
}

const fold = (s: string) => foldDiacritics(s.toLowerCase());

export function examItems(chapterId: string, seed: number, entries: readonly LexiconEntry[]): ExamDraw | undefined {
	const chapter = allChapters().find((c) => c.id === chapterId);
	if (!chapter) return undefined;
	const rand = rng(seed);
	const arc = chapterArc(chapterId)!;
	const stepUnits = (i: number) => arc[i]!.units as UnitId[];
	const wordUnits = stepUnits(1);
	const formUnits = stepUnits(2);
	const pairsUnit = stepUnits(3)[0];

	const used = new Set<string>();
	const drawFrom = (units: readonly UnitId[], n: number): LessonItem[] => {
		const out: LessonItem[] = [];
		for (const unit of shuffle(units, rand)) {
			if (out.length >= n) break;
			const info = unitInfo(unit);
			const top = candidatesFor(entries, unit).slice(0, info.kind === "words" ? 400 : 160);
			const fits = (c: Candidate) =>
				info.kind !== "words" || fold(c.entry.examples[c.index]!.cloze!.answer) === fold(entryLemma(c.entry));
			const pool =
				info.kind === "words"
					? [...new Set(top.map((c) => entryLemma(c.entry)))]
					: top.map((c) => c.entry.examples[c.index]!.cloze!.answer);
			const glosses = glossesOf(top);
			for (const c of shuffle(top.filter(fits), rand)) {
				if (out.length >= n) break;
				const id = `${c.entry.slug}#${c.index}`;
				if (used.has(id)) continue;
				used.add(id);
				out.push(buildItem(c, "choose", pool, rand, glosses));
			}
		}
		return out;
	};

	const words = drawFrom(wordUnits, 3);
	const forms = drawFrom(formUnits, pairsUnit ? 2 : 3);
	const pair = pairsUnit
		? buildPairsLesson(entries, pairsUnit, { seed, length: 1 })
				.items.filter((i) => !used.has(i.id))
				.slice(0, 1)
		: [];
	if (pair[0]) used.add(pair[0].id);
	const more = drawFrom(
		[...wordUnits, ...formUnits],
		Math.max(0, EXAM_LENGTH - words.length - forms.length - pair.length),
	);
	return { chapter: chapterId, seed, items: shuffle([...words, ...forms, ...pair, ...more], rand) };
}

export interface ExamScore {
	correct: number;
	total: number;
	ratio: number;
	passed: boolean;
	misses: string[];
}

export function scoreExam(items: readonly LessonItem[], answers: readonly unknown[]): ExamScore {
	let correct = 0;
	const misses: string[] = [];
	items.forEach((item, i) => {
		const pick = answers[i];
		const given = typeof pick === "number" ? item.options?.[pick] : undefined;
		if (given !== undefined && fold(given) === fold(item.answer)) correct++;
		else misses.push(item.id);
	});
	const total = items.length;
	const ratio = total > 0 ? correct / total : 0;
	return { correct, total, ratio, passed: total > 0 && ratio >= EXAM_PASS_MARK, misses };
}

export function bestAttempt<T extends { at: string; score: number; total: number; passed: boolean }>(
	attempts: readonly T[],
): T | null {
	return [...attempts].sort((a, b) => b.score - a.score || (a.at < b.at ? 1 : -1))[0] ?? null;
}

export interface ExamResult {
	at: string;
	score: number;
	total: number;
	passed: boolean;
}

export interface ExamSummary {
	attempts: number;
	best: ExamResult | null;
}

export function chapterHasExam(chapterId: string): boolean {
	const steps = chapterArc(chapterId) ?? [];
	return steps.some((s) => (s.step.id === "words" || s.step.id === "forms") && s.units.length > 0);
}

export function examSummaries(exams: Record<string, readonly ExamResult[]>): Record<string, ExamSummary> {
	const out: Record<string, ExamSummary> = {};
	for (const ch of allChapters()) {
		if (!chapterHasExam(ch.id)) continue;
		const attempts = exams[ch.id] ?? [];
		const best = bestAttempt(attempts);
		out[ch.id] = {
			attempts: attempts.length,
			best: best ? { at: best.at, score: best.score, total: best.total, passed: best.passed } : null,
		};
	}
	return out;
}

export function examLine(summary: ExamSummary): string {
	const mark = `pass mark ${Math.round(EXAM_PASS_MARK * 100)}%`;
	const best = summary.best;
	if (!best) return `Not taken yet · ${mark}`;
	if (best.passed) return `Passed · best ${best.score} of ${best.total}`;
	return `Best ${best.score} of ${best.total} · ${mark}`;
}
