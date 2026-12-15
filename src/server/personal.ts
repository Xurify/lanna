import { loadLexicon } from "../agent/lexicon.ts";
import type { LessonPlan } from "../core/lesson.ts";
import { buildPersonalLesson, type PersonalPractice } from "../core/personal.ts";
import { analysisStore } from "../store/analysis.ts";
import { progressStore } from "../store/progress.ts";
import { aspectFrames } from "./aspect-frames.ts";

const PERSONAL_PLAN_DAYS = 7;

function personalPractice(): PersonalPractice | null {
	return analysisStore.readSnapshot().file.guide?.practice ?? null;
}

export function personalPlanEntry(now = new Date()): { focus: string } | null {
	const guide = analysisStore.readSnapshot().file.guide;
	if (!guide?.practice || now.getTime() - Date.parse(guide.at) > PERSONAL_PLAN_DAYS * 86_400_000) return null;
	return { focus: guide.practice.focus[0] ?? "Your plan" };
}

export function personalLessonFor(seed = Date.now()): LessonPlan {
	const progress = progressStore.readSnapshot().record;
	return buildPersonalLesson(loadLexicon()?.entries ?? [], personalPractice(), progress.mixups, {
		seed,
		recent: new Set(progress.recent),
		frames: aspectFrames(),
	});
}
