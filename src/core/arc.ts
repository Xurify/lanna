import { allChapters, curriculumUnit } from "./curriculum.ts";
import type { Strand } from "./strands.ts";

type ArcStepId = "story" | "words" | "forms" | "pairs" | "scene" | "sound" | "exam";

type ArcStrand = Strand | "all";

interface ArcStep {
	id: ArcStepId;
	slovak: string;
	english: string;
	strand: ArcStrand;
}

const ARC_STEPS: ArcStep[] = [
	{ id: "story", slovak: "Príbeh", english: "Story", strand: "input" },
	{ id: "words", slovak: "Slová", english: "Words", strand: "form" },
	{ id: "forms", slovak: "Tvary", english: "Forms", strand: "form" },
	{ id: "pairs", slovak: "Dvojičky", english: "Pairs", strand: "form" },
	{ id: "scene", slovak: "Scéna", english: "Scene", strand: "output" },
	{ id: "sound", slovak: "Zvuk", english: "Sound", strand: "fluency" },
	{ id: "exam", slovak: "Skúška", english: "Exam", strand: "all" },
];

interface ChapterArcStep {
	step: ArcStep;
	units: string[];
}

export function chapterArc(chapterId: string): ChapterArcStep[] | undefined {
	const chapter = allChapters().find((c) => c.id === chapterId);
	if (!chapter) return undefined;
	const units = chapter.units.map((id) => curriculumUnit(id)!);
	const form = units.find((u) => u.kind === "drill" && !u.id.startsWith("lx-") && !u.id.startsWith("pairs-"));
	const goal = units.find((u) => u.kind === "goal");
	const provided: Record<ArcStepId, string[]> = {
		story: units.filter((u) => u.kind === "story").map((u) => u.id),
		words: units.filter((u) => u.kind === "words" || u.id.startsWith("lx-")).map((u) => u.id),
		forms: form ? [form.id] : [],
		pairs: units.filter((u) => u.id.startsWith("pairs-")).map((u) => u.id),
		scene: goal?.scene ? [goal.id] : [],
		sound: units.filter((u) => u.kind === "sound").map((u) => u.id),
		exam: [],
	};
	return ARC_STEPS.map((step) => ({ step, units: provided[step.id] }));
}
