import { MilestonesPage } from "@/components/milestones/milestones-page";
import { customMilestonesAvailable, milestonesReport, type MilestonesReport } from "@/src/server";

export const metadata = { title: "Milestones" };

export const dynamic = "force-dynamic";

export default function MilestonesRoute() {
	let report: MilestonesReport | null = null;
	try {
		report = milestonesReport(new Date());
	} catch {
		report = null;
	}
	return <MilestonesPage initialReport={report} modelReady={customMilestonesAvailable()} />;
}
