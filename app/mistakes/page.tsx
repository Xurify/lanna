import { MistakesPage } from "@/components/mistakes/mistakes-page";
import { mistakesReport, type MistakesReport } from "@/src/server";

export const metadata = { title: "Mistakes" };

export const dynamic = "force-dynamic";

export default function MistakesRoute() {
	let report: MistakesReport | null = null;
	try {
		report = mistakesReport();
	} catch {
		report = null;
	}
	return <MistakesPage initial={report} />;
}
