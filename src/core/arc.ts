import { allChapters, curriculumUnit, type ChapterState, type CurriculumUnit, type UnitState } from "./curriculum.ts";
import { unitHref } from "./app-content.ts";
import type { Strand } from "./strands.ts";

export type ArcStepId = "story" | "words" | "forms" | "pairs" | "scene" | "sound" | "exam";

type ArcStrand = Strand | "all";

export interface ArcStep {
	id: ArcStepId;
	english: string;
	names: Readonly<Record<string, string>>;
	strand: ArcStrand;
}

export const ARC_STEPS: readonly ArcStep[] = [
	{ id: "story", english: "Story", names: { slovak: "Príbeh", russian: "История", estonian: "Lugu" }, strand: "input" },
	{ id: "words", english: "Words", names: { slovak: "Slová", russian: "Слова", estonian: "Sõnad" }, strand: "form" },
	{ id: "forms", english: "Forms", names: { slovak: "Tvary", russian: "Формы", estonian: "Vormid" }, strand: "form" },
	{ id: "pairs", english: "Pairs", names: { slovak: "Dvojičky", russian: "Пары", estonian: "Paarid" }, strand: "form" },
	{ id: "scene", english: "Scene", names: { slovak: "Scéna", russian: "Сцена", estonian: "Stseen" }, strand: "output" },
	{ id: "sound", english: "Sound", names: { slovak: "Zvuk", russian: "Звук", estonian: "Häälik" }, strand: "fluency" },
	{ id: "exam", english: "Exam", names: { slovak: "Skúška", russian: "Экзамен", estonian: "Eksam" }, strand: "all" },
];

interface ChapterArcStep {
	step: ArcStep;
	units: string[];
}

export function stepOfUnit(unit: Pick<CurriculumUnit, "id" | "kind">): ArcStepId {
	if (unit.kind === "story") return "story";
	if (unit.kind === "sound") return "sound";
	if (unit.kind === "goal") return "scene";
	if (unit.kind === "words" || unit.id.startsWith("lx-")) return "words";
	if (unit.id.startsWith("pairs-")) return "pairs";
	return "forms";
}

export function chapterArc(chapterId: string): ChapterArcStep[] | undefined {
	const chapter = allChapters().find((c) => c.id === chapterId);
	if (!chapter) return undefined;
	const units = chapter.units.map((id) => curriculumUnit(id)!);
	return ARC_STEPS.map((step) => ({
		step,
		units: units.filter((unit) => stepOfUnit(unit) === step.id).map((unit) => unit.id),
	}));
}

export interface ArcFacts {
	storyRead: boolean;
	sceneSpoken: boolean;
	examPassed: boolean;
	hasExam: boolean;
}

export type ArcStepStatus = "done" | "now" | "ahead" | "locked";

export interface ArcStepState {
	id: ArcStepId;
	english: string;
	names: Readonly<Record<string, string>>;
	units: UnitState[];
	done: number;
	total: number;
	status: ArcStepStatus;
	href?: string;
}

const isBehind = (unit: UnitState) => unit.status === "done" || unit.status === "skipped";

export function chapterSteps(chapter: ChapterState, facts: ArcFacts): ArcStepState[] {
	const steps = ARC_STEPS.flatMap((step): Array<Omit<ArcStepState, "status"> & { isDone: boolean }> => {
		const units = chapter.units.filter((unit) => stepOfUnit(unit) === step.id);
		const base = { id: step.id, english: step.english, names: step.names, units };
		if (step.id === "exam") {
			if (!facts.hasExam) return [];
			return [
				{
					...base,
					done: facts.examPassed ? 1 : 0,
					total: 1,
					isDone: facts.examPassed,
					href: `/exam?chapter=${chapter.id}`,
				},
			];
		}
		if (step.id === "story") {
			const isDone = facts.storyRead || units.some(isBehind);
			const next = units.find((unit) => !isBehind(unit));
			return [{ ...base, done: isDone ? 1 : 0, total: 1, isDone, href: (next && unitHref(next)) ?? "/read" }];
		}
		if (step.id === "scene") {
			const scene = units.find((unit) => unit.scene)?.scene;
			if (!scene)
				return units.length
					? [{ ...base, done: units.filter(isBehind).length, total: units.length, isDone: units.every(isBehind) }]
					: [];
			return [
				{
					...base,
					done: facts.sceneSpoken ? 1 : 0,
					total: 1,
					isDone: facts.sceneSpoken,
					href: `/speak/tutor?scene=${scene}`,
				},
			];
		}
		if (!units.length) return [];
		const done = units.filter(isBehind).length;
		const next = units.find((unit) => unit.status === "open" || unit.status === "started");
		const href = next && unitHref(next);
		return [{ ...base, done, total: units.length, isDone: done === units.length, ...(href ? { href } : {}) }];
	});
	const now = steps.find((step) => !step.isDone)?.id;
	return steps.map(({ isDone, ...step }) => ({
		...step,
		status: isDone ? "done" : !chapter.open ? "locked" : step.id === now && !chapter.cleared ? "now" : "ahead",
	}));
}

interface PracticedDay {
	units?: Readonly<Record<string, number>>;
}

export function chapterStart(
	chapter: Pick<ChapterState, "units">,
	days: Readonly<Record<string, PracticedDay | undefined>>,
): string | undefined {
	const ids = new Set(chapter.units.map((unit) => unit.id));
	return Object.keys(days)
		.filter((day) => Object.keys(days[day]?.units ?? {}).some((unit) => ids.has(unit)))
		.sort()[0];
}

export function chapterDay(
	chapter: Pick<ChapterState, "units">,
	days: Readonly<Record<string, PracticedDay | undefined>>,
	activeDays: ReadonlySet<string>,
	today: string,
): number {
	const first = chapterStart(chapter, days);
	if (!first || first > today) return 1;
	return new Set([...activeDays, today].filter((day) => day >= first && day <= today)).size;
}
