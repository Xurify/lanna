import { apiRoute } from "@/src/server/api-route";
import { storageReport } from "@/src/server/storage";

export const dynamic = "force-dynamic";

export const GET = apiRoute(async function GET() {
	return Response.json(await storageReport());
});
