import { apiRoute } from "@/src/server/api-route";
import { BODY_LIMITS } from "@/src/server/body-limit";
import { parseClientVoiceUsage, recordVoiceUsage } from "@/src/server/voice-usage";

export const dynamic = "force-dynamic";

export const POST = apiRoute({ maxBytes: BODY_LIMITS.json }, async function POST(req: Request) {
	let body: unknown;
	try {
		body = await req.json();
	} catch {
		return Response.json({ message: "bad request" }, { status: 400 });
	}
	const usage = parseClientVoiceUsage(body);
	if (!usage) return Response.json({ message: "not a voice call this app reports" }, { status: 400 });
	recordVoiceUsage(usage);
	return Response.json({ ok: true });
});
