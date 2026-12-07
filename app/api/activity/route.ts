import { apiRoute } from "@/src/server/api-route";
import { activityFeed } from "@/src/server/observability";

export const dynamic = "force-dynamic";

export const GET = apiRoute(async function GET() {
	return Response.json(activityFeed());
});
