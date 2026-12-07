/**
 * POST /api/progress/time {activity, ms, tz?} — active practice time that no
 * finished session carries: a lesson or card left unfinished, a tab closed
 * mid-session (the client sends it as it leaves). Adds minutes to the day
 * and to the activity, nothing else; counts and XP wait for a session that
 * finishes. Returns {minutes} added (src/core/active-time.ts).
 */
import { apiRoute, readJsonBody, tzOffset } from "@/src/server/api-route";
import { recordActiveTime } from "@/src/server/lesson";
import { isTimedActivity } from "@/src/core";

export const dynamic = "force-dynamic";

/** No single send is longer than this (the tab was open, not the learner). */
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
