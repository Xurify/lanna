/**
 * POST /api/speak/self-talk — completes a guided self-talk session.
 * Awards XP and logs active practice time to the Speaking strand.
 */

import { apiRoute, readJsonBody, publicErrorMessage, tzOffset } from "@/src/server/api-route";
import { completeSelfTalk } from "@/src/server/self-talk";

export const dynamic = "force-dynamic";

export const POST = apiRoute(async function POST(req: Request) {
	const body = (await readJsonBody(req)) as {
		promptId?: unknown;
		activeSec?: unknown;
		transcript?: unknown;
		tz?: unknown;
	} | null;

	if (!body || typeof body.promptId !== "string" || !body.promptId.trim()) {
		return Response.json({ message: "promptId is required" }, { status: 400 });
	}

	const activeSec = typeof body.activeSec === "number" && Number.isFinite(body.activeSec) ? body.activeSec : 0;
	const transcript = typeof body.transcript === "string" ? body.transcript.slice(0, 5000) : "";
	const tz = tzOffset(body.tz);

	try {
		const outcome = completeSelfTalk({
			promptId: body.promptId.trim(),
			activeSec,
			transcript,
			tz,
		});
		return Response.json(outcome);
	} catch (err) {
		const message = publicErrorMessage(err);
		return Response.json({ message }, { status: 400 });
	}
});
