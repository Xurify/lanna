import { allChapters, curriculumUnit } from "./curriculum.ts";
import { chapterArc, type ArcStepId } from "./arc.ts";
import { activeCourse } from "./course.ts";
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
import { compareAnswer, foldDiacritics } from "./language.ts";
import { entryLemma, exampleText, type LexiconEntry } from "./review.ts";
import { getSoundsForLanguage, twinIn } from "./sounds.ts";
import { sceneOptionText, scriptFor, tutorLineText } from "./speak-script.ts";

export const EXAM_LENGTH = 10;
export const EXAM_PASS_MARK = 0.8;
export const EXAM_MIN_ITEMS = 5;

export type ExamAsk = "choose" | "type" | "listen" | "reply";

export interface ExamItem {
	id: string;
	ask: ExamAsk;
	step: ArcStepId;
	unit: string;
	slug?: string;
	before: string;
	after: string;
	sentence: string;
	translation: string;
	hint: string;
	hintIs?: "meaning" | "base" | "pair";
	person?: LessonItem["person"];
	answer: string;
	alternatives?: readonly string[];
	options?: string[];
	prompt?: { text: string; en: string };
	whys?: Array<string | undefined>;
}

export interface ExamDraw {
	chapter: string;
	seed: number;
	items: ExamItem[];
}

const fold = (s: string) => foldDiacritics(s.toLowerCase());

function fromLesson(item: LessonItem, step: ArcStepId): ExamItem {
	return {
		id: item.id,
		ask: item.kind === "type" ? "type" : "choose",
		step,
		unit: item.unit,
		slug: item.slug,
		before: item.before,
		after: item.after,
		sentence: item.sentence,
		translation: item.translation,
		hint: item.hint,
		hintIs: step === "pairs" ? "pair" : step === "words" || item.unit === "modal-inf" ? "meaning" : "base",
		...(item.person ? { person: item.person } : {}),
		answer: item.answer,
		...(item.alternatives ? { alternatives: item.alternatives } : {}),
		...(item.options ? { options: item.options } : {}),
	};
}

function listeningItem(
	unitIds: readonly string[],
	entries: readonly LexiconEntry[],
	language: string,
	rand: () => number,
): ExamItem | undefined {
	const unit = shuffle(unitIds, rand)[0];
	const sound = unit && getSoundsForLanguage(language).find((def) => def.id === unit);
	if (!sound) return undefined;
	for (const line of shuffle(sound.lines, rand)) {
		const twin = twinIn(line, sound);
		if (!twin) continue;
		const entry = entries.find((e) => e.slug === twin.slug);
		const example = entry?.examples.find((ex) => exampleText(ex) === line);
		const at = line.toLocaleLowerCase("sk-SK").indexOf(twin.sk.toLocaleLowerCase("sk-SK"));
		return {
			id: `sound:${unit}:${line}`,
			ask: "listen",
			step: "sound",
			unit,
			slug: twin.slug,
			before: line.slice(0, at),
			after: line.slice(at + twin.sk.length),
			sentence: line,
			translation: example?.en ?? twin.en,
			hint: sound.twins.map((t) => `${t.sk} (${t.en})`).join(" · "),
			answer: twin.sk,
			options: shuffle(
				sound.twins.map((t) => t.sk),
				rand,
			),
		};
	}
	return undefined;
}

function sceneItem(unitIds: readonly string[], language: string, rand: () => number): ExamItem | undefined {
	const unit = unitIds.map((id) => curriculumUnit(id)!).find((u) => u.scene);
	const script = unit?.scene ? scriptFor(unit.scene, language) : undefined;
	if (!unit || !script) return undefined;
	const fair = script.turns.filter((turn) => turn.exam !== false);
	const turn = fair[Math.floor(rand() * fair.length)]!;
	const index = script.turns.indexOf(turn);
	const options = shuffle(turn.options, rand);
	const answer = sceneOptionText(options.find((option) => option.correct)!);
	const line = tutorLineText(turn.tutor);
	return {
		id: `scene:${script.scene}:${index}`,
		ask: "reply",
		step: "scene",
		unit: unit.id,
		before: "",
		after: "",
		sentence: answer,
		translation: turn.tutor.en,
		hint: "",
		answer,
		options: options.map(sceneOptionText),
		prompt: { text: line, en: turn.tutor.en },
		whys: options.map((option) => option.why),
	};
}

export function examItems(chapterId: string, seed: number, entries: readonly LexiconEntry[]): ExamDraw | undefined {
	const chapters = allChapters();
	const chapter = chapters.find((c) => c.id === chapterId);
	if (!chapter) return undefined;
	const rand = rng(seed);
	const language = activeCourse()?.language ?? "slovak";
	const unitsOf = (id: string, step: ArcStepId) =>
		chapterArc(id)!
			.find((s) => s.step.id === step)!
			.units.filter((u) => curriculumUnit(u)?.kind !== "tutor");
	const own = (step: ArcStepId) => unitsOf(chapterId, step);
	const words = own("words") as UnitId[];
	const forms = own("forms") as UnitId[];

	const used = new Set<string>();
	const drawFrom = (units: readonly UnitId[], n: number, kind: "choose" | "type"): ExamItem[] => {
		const out: ExamItem[] = [];
		for (const unit of shuffle(units, rand)) {
			if (out.length >= n) break;
			const info = unitInfo(unit);
			const isWords = info.kind === "words";
			const top = candidatesFor(entries, unit).slice(0, isWords ? 400 : 160);
			const fits = (c: Candidate) =>
				!isWords || fold(c.entry.examples[c.index]!.cloze!.answer) === fold(entryLemma(c.entry));
			const pool = isWords
				? [...new Set(top.map((c) => entryLemma(c.entry)))]
				: top.map((c) => c.entry.examples[c.index]!.cloze!.answer);
			const glosses = glossesOf(top);
			for (const c of shuffle(top.filter(fits), rand)) {
				if (out.length >= n) break;
				const id = `${c.entry.slug}#${c.index}`;
				if (used.has(id)) continue;
				const item = buildItem(c, kind, pool, rand, glosses);
				if (kind === "choose" && (item.options?.length ?? 0) < 2) continue;
				used.add(id);
				out.push(fromLesson(item, isWords ? "words" : "forms"));
			}
		}
		return out;
	};

	const items: ExamItem[] = [];
	const pairsUnit = own("pairs")[0] as UnitId | undefined;
	if (pairsUnit) {
		const pair = buildPairsLesson(entries, pairsUnit, { seed, length: 1 }).items[0];
		if (pair?.options) {
			used.add(pair.id);
			items.push(fromLesson({ ...pair, kind: "choose" }, "pairs"));
		}
	}
	const heard = listeningItem(own("sound"), entries, language, rand);
	if (heard) items.push(heard);
	const reply = sceneItem(own("scene"), language, rand);
	if (reply) items.push(reply);

	items.push(...drawFrom(words, 2, "choose"), ...drawFrom(words, 1, "type"));
	items.push(
		...drawFrom(
			forms.filter((unit) => unit !== "modal-inf"),
			2,
			"type",
		),
		...drawFrom(forms, 2, "choose"),
	);
	const missing = () => Math.max(0, EXAM_LENGTH - items.length);
	items.push(...drawFrom([...words, ...forms], missing(), "choose"));
	if (missing() > 0) {
		const siblings = chapters.filter((c) => c.stage === chapter.stage && c.id !== chapterId);
		const others = siblings.flatMap((c) => [...unitsOf(c.id, "words"), ...unitsOf(c.id, "forms")]) as UnitId[];
		const typed = drawFrom(
			others.filter((unit) => unit !== "modal-inf"),
			Math.min(3, missing()),
			"type",
		);
		items.push(...typed);
		while (missing() > 0) {
			const more = shuffle(others, rand).flatMap((unit) => (missing() > 0 ? drawFrom([unit], 1, "choose") : []));
			if (!more.length) break;
			items.push(...more.slice(0, missing()));
		}
	}
	return { chapter: chapterId, seed, items: shuffle(items, rand) };
}

export type ExamAnswer = number | string | null;

export function examAnswerRight(item: ExamItem, answer: unknown): boolean {
	if (item.ask === "type") {
		if (typeof answer !== "string") return false;
		return compareAnswer(item.answer, answer, activeCourse()?.tag ?? "sk-SK", item.alternatives ?? []) !== "wrong";
	}
	return typeof answer === "number" && item.options?.[answer] === item.answer;
}

export interface ExamScore {
	correct: number;
	total: number;
	ratio: number;
	passed: boolean;
	misses: string[];
}

export function scoreExam(items: readonly ExamItem[], answers: readonly unknown[]): ExamScore {
	const misses = items.filter((item, i) => !examAnswerRight(item, answers[i])).map((item) => item.id);
	const total = items.length;
	const correct = total - misses.length;
	const ratio = total > 0 ? correct / total : 0;
	return { correct, total, ratio, passed: total > 0 && ratio >= EXAM_PASS_MARK, misses };
}

export function unitsToReview(items: readonly ExamItem[], misses: readonly string[]): string[] {
	const missed = new Set(misses);
	return [...new Set(items.filter((item) => missed.has(item.id)).map((item) => item.unit))];
}

export function bestAttempt<T extends { at: string; score: number; total: number; passed: boolean }>(
	attempts: readonly T[],
): T | null {
	return [...attempts].sort((a, b) => b.score / b.total - a.score / a.total || (a.at < b.at ? 1 : -1))[0] ?? null;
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

export function passedExams(exams: Readonly<Record<string, readonly ExamResult[]>>): Set<string> {
	return new Set(Object.keys(exams).filter((chapter) => exams[chapter]!.some((attempt) => attempt.passed)));
}

export function chapterHasExam(chapterId: string): boolean {
	const steps = chapterArc(chapterId) ?? [];
	return steps.some((s) => ["words", "forms", "sound", "scene"].includes(s.step.id) && s.units.length > 0);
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

export function examLine(summary: ExamSummary, opens?: string): string {
	const need = `${Math.ceil(EXAM_PASS_MARK * EXAM_LENGTH)} of ${EXAM_LENGTH} right passes`;
	const best = summary.best;
	if (best?.passed) return `Passed · best ${best.score} of ${best.total}`;
	const ahead = opens ? `${need} and opens “${opens}”` : need;
	return best ? `Best ${best.score} of ${best.total} · ${ahead}` : ahead;
}
