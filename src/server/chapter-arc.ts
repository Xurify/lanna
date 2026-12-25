import { hasDrawableExam } from "../agent/learner-curriculum.ts";
import {
	chapterHasExam,
	chapterStart,
	dayKey,
	passedExams,
	type ArcFacts,
	type CurriculumState,
} from "../core/index.ts";
import type { ProgressRecord } from "../store/progress.ts";
import { progressStore } from "../store/progress.ts";
import { speakStore } from "../store/speak.ts";
import { storyStore } from "../store/stories.ts";

export function chapterFacts(
	record: Pick<ProgressRecord, "days" | "exams" | "scenes">,
	curriculum: CurriculumState,
	tz?: number,
): Record<string, ArcFacts> {
	const reads = storyStore.readsSnapshot().entries;
	const chapterOf = new Map(storyStore.listSnapshot().entries.map((story) => [story.id, story.chapter]));
	const spoken = [
		...speakStore
			.list()
			.flatMap((session) => (session.turns > 0 ? [{ scene: session.scene, at: session.startedAt }] : [])),
		...Object.entries(record.scenes ?? {}).map(([scene, at]) => ({ scene, at })),
	].map(({ scene, at }) => ({ scene, day: dayKey(new Date(at), tz) }));
	const passed = passedExams(record.exams);
	const seenScenes = new Set<string>();
	const facts: Record<string, ArcFacts> = {};
	for (const chapter of curriculum.chapters) {
		const start = chapterStart(chapter, record.days);
		const scene = chapter.units.find((unit) => unit.kind === "goal")?.scene;
		const isFirstWithScene = !!scene && !seenScenes.has(scene);
		if (scene) seenScenes.add(scene);
		facts[chapter.id] = {
			storyRead: reads.some(
				(read) =>
					chapterOf.get(read.storyId) === chapter.id ||
					(start !== undefined && chapter.id === curriculum.current && read.day >= start),
			),
			sceneSpoken: spoken.some(
				(session) => session.scene === scene && (isFirstWithScene || (start !== undefined && session.day >= start)),
			),
			examPassed: passed.has(chapter.id),
			hasExam: chapter.id === curriculum.current ? hasDrawableExam(chapter.id) : chapterHasExam(chapter.id),
		};
	}
	return facts;
}

export function recordScript(scene: string, now = new Date()): void {
	const progress = progressStore.read();
	progress.scenes = { ...progress.scenes, [scene]: now.toISOString() };
	progressStore.write(progress);
}
