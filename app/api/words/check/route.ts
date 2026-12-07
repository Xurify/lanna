import { apiRoute, readJsonBody, publicErrorMessage, tzOffset } from "@/src/server/api-route";
import { answerWordCheck, finishWordCheck, startWordCheck } from "@/src/server/word-estimate";

export const dynamic = "force-dynamic";

const MAX_ANSWER_MS = 10 * 60_000;
const MAX_ACTIVE_MS = 60 * 60_000;

interface Body {
	action?: unknown;
	id?: unknown;
	slug?: unknown;
	typed?: unknown;
	ms?: unknown;
	activeMs?: unknown;
	tz?: unknown;
}

const boundedMs = (value: unknown, max: number) =>
	typeof value === "number" && Number.isFinite(value) && value >= 0 ? Math.min(value, max) : undefined;

export const POST = apiRoute(async function POST(req: Request) {
	const body = (await readJsonBody(req)) as Body | null;
	try {
		if (body?.action === "start") return Response.json(startWordCheck());
		if (typeof body?.id !== "string") return Response.json({ message: "id is required" }, { status: 400 });
		if (body.action === "answer") {
			if (typeof body.slug !== "string") return Response.json({ message: "slug is required" }, { status: 400 });
			const typed = typeof body.typed === "string" ? body.typed : null;
			return Response.json(
				await answerWordCheck({ id: body.id, slug: body.slug, typed, ms: boundedMs(body.ms, MAX_ANSWER_MS) }),
			);
		}
		if (body.action === "finish") {
			const tz = tzOffset(body.tz);
			return Response.json(finishWordCheck({ id: body.id, activeMs: boundedMs(body.activeMs, MAX_ACTIVE_MS), tz }));
		}
		return Response.json({ message: "action must be start, answer or finish" }, { status: 400 });
	} catch (err) {
		return Response.json({ message: publicErrorMessage(err) }, { status: 400 });
	}
});
