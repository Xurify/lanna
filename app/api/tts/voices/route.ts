import { apiRoute, NO_STORE } from "@/src/server/api-route";
import { listTtsVoices } from "@/src/server/tts";

export const dynamic = "force-dynamic";

export const GET = apiRoute(async function GET() {
	const catalog = await listTtsVoices();
	return Response.json(catalog, { headers: { "cache-control": NO_STORE } });
});
