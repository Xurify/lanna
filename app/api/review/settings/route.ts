/** PUT /api/review/settings {newPerDay?, retention?} — the deck's knobs. */

import { apiRoute, readJsonBody } from "@/src/server/api-route";
import { updateReviewSettings } from "@/src/server/review";

export const dynamic = "force-dynamic";

export const PUT = apiRoute(async function PUT(req: Request) {
	const body = (await readJsonBody(req)) as {
		newPerDay?: unknown;
		retention?: unknown;
	} | null;
	return Response.json({
		settings: updateReviewSettings({
			...(typeof body?.newPerDay === "number" ? { newPerDay: body.newPerDay } : {}),
			...(typeof body?.retention === "number" ? { retention: body.retention } : {}),
		}),
	});
});
