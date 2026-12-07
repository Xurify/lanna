/**
 * Get ready for a video (E70, src/server/watch-prep.ts): the briefing a
 * learner studies before a video they cannot yet follow.
 * GET ?id=<videoId> — the kept briefing, or {prep: null}. No model call.
 * POST {action: "make", videoId, force?} — the kept briefing, or one
 *   cheap-slot request (two when the summary is written again; always
 *   fresh with force). 503 when no model is set.
 * POST {action: "finish", videoId, results: [{id, verdict, assisted}],
 *   activeMs?, tz?} — the keys typed into their lines: XP, reps and minutes
 *   for the day, missed words to Review, missed lines back in Listen.
 */
import { apiRoute, readJsonBody, publicErrorMessage, tzOffset } from "@/src/server/api-route";
import { keptPrep, makePrep, recordPrep } from "@/src/server/watch-prep";
import { gapResultsFrom, isVideoId } from "@/src/core";
import { modelErrorStatus } from "@/src/server/model-error";

export const dynamic = "force-dynamic";

export const GET = apiRoute(async function GET(req: Request) {
	const id = new URL(req.url).searchParams.get("id");
	if (!id || !isVideoId(id)) return Response.json({ message: "id is required" }, { status: 400 });
	return Response.json({ prep: keptPrep(id) });
});

export const POST = apiRoute(async function POST(req: Request) {
	const body = (await readJsonBody(req)) as {
		action?: unknown;
		videoId?: unknown;
		force?: unknown;
		results?: unknown;
		activeMs?: unknown;
		tz?: unknown;
	} | null;
	if (!body || typeof body.videoId !== "string" || !isVideoId(body.videoId))
		return Response.json({ message: "videoId is required" }, { status: 400 });
	if (body.action === "make") {
		try {
			return Response.json({ prep: await makePrep(body.videoId, { force: body.force === true }) });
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
				recordPrep({
					videoId: body.videoId,
					results,
					activeMs: typeof body.activeMs === "number" && Number.isFinite(body.activeMs) ? body.activeMs : undefined,
					tz: tzOffset(tz),
				}),
			);
		} catch (err) {
			return Response.json({ message: publicErrorMessage(err) }, { status: 400 });
		}
	}
	return Response.json({ message: "action must be make or finish" }, { status: 400 });
});
