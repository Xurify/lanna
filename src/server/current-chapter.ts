import { learnerCurriculum } from "../agent/learner-curriculum.ts";
import { allChapters } from "../core/index.ts";
import { progressStore } from "../store/progress.ts";

export function currentChapter() {
	const state = learnerCurriculum(progressStore.read());
	return allChapters().find((chapter) => chapter.id === state.current);
}
