/**
 * Study sections for a prepared video (E62, src/server/watch-sections.ts).
 * GET ?id=<videoId> — the kept sections, or {sections: null}. No model call.
 * POST {action: "find", videoId, force?} — find them: the kept answer, or one
 *   cheap-slot request (always one with force). 503 when no model is set.
 * POST {action: "finish", videoId, section, results: [{id, verdict, assisted}],
 *   activeMs?, tz?} — a practiced section: XP, reps and minutes for the day,
 *   missed words to Review, missed lines back in Listen.
 */
import { apiRoute, readJsonBody, publicErrorMessage, tzOffset } from "@/src/server/api-route";
import { findSections, keptSections, recordSection } from "@/src/server/watch-sections";
import { gapResultsFrom, isVideoId } from "@/src/core";
import { modelErrorStatus } from "@/src/server/model-error";

export const dynamic = "force-dynamic";

export const GET = apiRoute(async function GET(req: Request) {
	const id = new URL(req.url).searchParams.get("id");
	if (!id || !isVideoId(id)) return Response.json({ message: "id is required" }, { status: 400 });
	return Response.json({ sections: keptSections(id) });
});

export const POST = apiRoute(async function POST(req: Request) {
	const body = (await readJsonBody(req)) as {
		action?: unknown;
		videoId?: unknown;
		force?: unknown;
		section?: unknown;
		results?: unknown;
		activeMs?: unknown;
		tz?: unknown;
	} | null;
	if (!body || typeof body.videoId !== "string" || !isVideoId(body.videoId))
		return Response.json({ message: "videoId is required" }, { status: 400 });
	if (body.action === "find") {
		try {
			return Response.json({ sections: await findSections(body.videoId, { force: body.force === true }) });
		} catch (err) {
			const message = publicErrorMessage(err);
			return Response.json(
				{ message },
				{ status: modelErrorStatus(message, { notFound: /unknown video/, badRequest: /not in the language/ }) },
			);
		}
	}
	if (body.action === "finish") {
		const results = gapResultsFrom(body.results);
		const tz = Number(body.tz);
		try {
			return Response.json(
				recordSection({
					videoId: body.videoId,
					section: Number(body.section),
					results,
					activeMs: typeof body.activeMs === "number" && Number.isFinite(body.activeMs) ? body.activeMs : undefined,
					tz: tzOffset(tz),
				}),
			);
		} catch (err) {
			return Response.json({ message: publicErrorMessage(err) }, { status: 400 });
		}
	}
	return Response.json({ message: "action must be find or finish" }, { status: 400 });
});
