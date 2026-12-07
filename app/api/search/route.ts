import { apiRoute } from "@/src/server/api-route";
import { searchStatus } from "@/src/server/search";

export const dynamic = "force-dynamic";

export const GET = apiRoute(async function GET() {
	return Response.json(searchStatus());
});
