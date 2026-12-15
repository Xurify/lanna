import { apiRoute, readJsonBody, publicErrorMessage, tzOf } from "@/src/server/api-route";
import { recordReviewXp } from "@/src/server/lesson";
import { answerReview, reviewStatus, spansOf } from "@/src/server/review";

export const dynamic = "force-dynamic";

export const GET = apiRoute(async function GET(req: Request) {
	const params = new URL(req.url).searchParams;
	const peek = params.get("peek") !== null;
	const baseline = params.get("mode") === "baseline";
	return Response.json(reviewStatus(new Date(), tzOf(req), { mint: !peek, baseline }));
});

export const POST = apiRoute(async function POST(req: Request) {
	const body = (await readJsonBody(req)) as {
		cardId?: unknown;
		given?: unknown;
		ms?: unknown;
		activeMs?: unknown;
		rating?: unknown;
		hints?: unknown;
		picked?: unknown;
		spans?: unknown;
		tz?: unknown;
		baseline?: unknown;
	} | null;
	if (typeof body?.cardId !== "string" || typeof body.given !== "string") {
		return Response.json({ message: "cardId and given are required strings" }, { status: 400 });
	}
	const rating =
		body.rating === 1 || body.rating === 2 || body.rating === 3 || body.rating === 4 ? body.rating : undefined;
	const ms = typeof body.ms === "number" && Number.isFinite(body.ms) ? body.ms : undefined;
	try {
		const hints = typeof body.hints === "number" && body.hints > 0 ? Math.min(2, Math.floor(body.hints)) : undefined;
		const spans = spansOf(body.spans);
		const outcome = answerReview({
			cardId: body.cardId,
			given: body.given,
			ms,
			rating,
			hints,
			picked: body.picked === true,
			spans,
		});
		const activeMs = typeof body.activeMs === "number" && Number.isFinite(body.activeMs) ? body.activeMs : undefined;
		const xp = recordReviewXp(outcome.verdict, tzOf(req), new Date(), ms, activeMs);
		const baseline = body.baseline === true || new URL(req.url).searchParams.get("mode") === "baseline";
		return Response.json({
			...outcome,
			xp,
			status: reviewStatus(new Date(), tzOf(req) ?? (typeof body.tz === "number" ? body.tz : undefined), {
				mint: true,
				baseline,
			}),
		});
	} catch (err) {
		return Response.json({ message: publicErrorMessage(err) }, { status: 404 });
	}
});
