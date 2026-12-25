import { apiRoute } from "@/src/server/api-route";
import { readSettings } from "@/src/server/route-stores";

export const dynamic = "force-dynamic";

export const GET = apiRoute(async function GET() {
	return Response.json({ settings: readSettings() });
});
