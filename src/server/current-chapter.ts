import { allChapters, curriculumState } from "../core/index.ts";
import { defaultGoal, progressStore } from "../store/progress.ts";

export function currentChapter() {
	const progress = progressStore.read();
	const goal = progress.goal ?? defaultGoal();
	const state = curriculumState(progress.units, goal.level, { startChapter: goal.startChapter });
	return allChapters().find((chapter) => chapter.id === state.current);
}
