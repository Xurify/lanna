import { PlanPage } from "@/components/plan/plan-page";
import { chartData } from "@/components/quiet/chart-data";
import type { SkillWeek } from "@/src/core";
import {
	activeLanguage,
	skillProgress,
	milestonesReport,
	progressSummary,
	scoredChapterScene,
	type MilestonesReport,
} from "@/src/server";

export const metadata = { title: "Progress" };

export const dynamic = "force-dynamic";

export default function PlanRoute() {
	const now = new Date();
	const tz = now.getTimezoneOffset();
	const summary = progressSummary(tz, now);
	const skills: SkillWeek[] = skillProgress(now, tz);
	const scene = scoredChapterScene();
	if (scene) skills.at(-1)!.tutorHref = "/speak/tutor?scene=" + encodeURIComponent(scene.id);
	let report: MilestonesReport | null = null;
	try {
		report = milestonesReport(now, tz);
	} catch {
		report = null;
	}
	return (
		<PlanPage
			language={activeLanguage().english}
			skills={skills}
			goal={summary.goal}
			practice={summary.practice}
			chapter={summary.curriculum.chapters.find((chapter) => chapter.id === summary.curriculum.current)}
			report={report}
			weak={summary.weakSpots}
			stamps={summary.stamps.all}
			log={summary.log}
			charts={chartData(summary)}
		/>
	);
}
