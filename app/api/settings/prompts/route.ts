import { apiRoute } from "@/src/server/api-route";
import { effectivePromptSegments, readSettingsRecord } from "@/src/server/route-stores";

export const dynamic = "force-dynamic";

export const GET = apiRoute(async function GET() {
	const switches = readSettingsRecord()?.agent?.prompts ?? {};
	return Response.json({
		chat: effectivePromptSegments("chat", switches),
	});
});
