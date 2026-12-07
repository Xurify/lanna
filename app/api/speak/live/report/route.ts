/** GET /api/speak/live/report — the saved talks and their trends. */

import { apiRoute } from "@/src/server/api-route";
import { liveReports } from "@/src/server/speak-live";

export const dynamic = "force-dynamic";

export const GET = apiRoute(async function GET() {
	return Response.json(liveReports());
});
