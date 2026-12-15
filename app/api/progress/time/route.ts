import { apiRoute, readJsonBody, tzOffset } from "@/src/server/api-route";
import { recordActiveTime } from "@/src/server/lesson";
import { isTimedActivity } from "@/src/core";

export const dynamic = "force-dynamic";

const MAX_MS = 6 * 3_600_000;

export const POST = apiRoute(async function POST(req: Request) {
	const body = (await readJsonBody(req)) as { activity?: unknown; ms?: unknown; tz?: unknown } | null;
	if (!body || !isTimedActivity(body.activity))
		return Response.json({ message: "activity must be a timed activity" }, { status: 400 });
	if (typeof body.ms !== "number" || !Number.isFinite(body.ms) || body.ms < 0)
		return Response.json({ message: "ms must be a non-negative number" }, { status: 400 });
	const tz = tzOffset(body.tz);
	return Response.json({ minutes: recordActiveTime(body.activity, Math.min(body.ms, MAX_MS), tz) });
});
