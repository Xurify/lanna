import { apiRoute } from "@/src/server/api-route";
import { keyStatuses, providerKeyList } from "@/src/server/keys";

export const dynamic = "force-dynamic";

export const GET = apiRoute(async function GET() {
	return Response.json({ keys: keyStatuses(), providers: providerKeyList() });
});
