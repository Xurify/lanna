import { PROVIDER_KEYS } from "@/src/core";
import { apiRoute } from "@/src/server/api-route";
import { keyStatuses } from "@/src/server/keys";

export const dynamic = "force-dynamic";

export const GET = apiRoute(async function GET() {
	return Response.json({ keys: keyStatuses(), providers: PROVIDER_KEYS });
});
