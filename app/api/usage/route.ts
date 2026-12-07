import { apiRoute } from "@/src/server/api-route";
import { usageReportAsync } from "@/src/server/usage-report";

export const dynamic = "force-dynamic";

export const GET = apiRoute(async function GET() {
	return Response.json(await usageReportAsync());
});
