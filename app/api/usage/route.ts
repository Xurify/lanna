/**
 * GET /api/usage — the spending report (src/server/usage-report.ts):
 * what every tutor session and background job has cost
 * so far, by month and by kind, plus the audio library's size. Read-only,
 * folded from the records on disk at request time.
 */

import { apiRoute } from "@/src/server/api-route";
import { usageReportAsync } from "@/src/server/usage-report";

export const dynamic = "force-dynamic";

export const GET = apiRoute(async function GET() {
	return Response.json(await usageReportAsync());
});
