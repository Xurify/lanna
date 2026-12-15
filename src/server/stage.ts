import { stageSentence, type StageView } from "../core/stage.ts";
import { milestonesReport } from "./milestones.ts";

export function stageNow(now = new Date(), tz = now.getTimezoneOffset()): StageView {
	return stageSentence(milestonesReport(now, tz).milestones);
}
