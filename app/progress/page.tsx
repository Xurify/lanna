import { PlanPage } from "@/components/plan/plan-page";
import { chartData } from "@/components/quiet/chart-data";
import { activeLanguage, skillProgress, milestonesReport, progressSummary, type MilestonesReport } from "@/src/server";

export const metadata = { title: "Progress" };

export const dynamic = "force-dynamic";

export default function PlanRoute() {
	const now = new Date();
	const tz = now.getTimezoneOffset();
	const summary = progressSummary(tz, now);
	let report: MilestonesReport | null = null;
	try {
		report = milestonesReport(now, tz);
	} catch {
		report = null;
	}
	return (
		<PlanPage
			language={activeLanguage().english}
			skills={skillProgress(now, tz)}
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
