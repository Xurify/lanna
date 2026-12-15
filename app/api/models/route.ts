import { apiRoute } from "@/src/server/api-route";
import { modelCatalog } from "@/src/server/model-catalog";

export const GET = apiRoute(function GET() {
	return Response.json(modelCatalog(), { headers: { "Cache-Control": "no-store" } });
});
