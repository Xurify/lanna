import { apiRoute } from "@/src/server/api-route";
import { liveReports } from "@/src/server/speak-live";

export const dynamic = "force-dynamic";

export const GET = apiRoute(async function GET() {
	return Response.json(liveReports());
});
