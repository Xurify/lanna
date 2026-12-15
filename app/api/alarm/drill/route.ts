import { apiRoute, tzOf } from "@/src/server/api-route";
import { alarmDrillFor } from "@/src/server/alarm";
import { DEFAULT_ALARM_REQUIRED_CORRECT, MAX_ALARM_REQUIRED_CORRECT, MIN_ALARM_REQUIRED_CORRECT } from "@/src/core";

export const dynamic = "force-dynamic";

function parseCount(request: Request): number {
	const raw = Number(new URL(request.url).searchParams.get("count") ?? DEFAULT_ALARM_REQUIRED_CORRECT);
	if (!Number.isFinite(raw)) return DEFAULT_ALARM_REQUIRED_CORRECT;
	return Math.min(MAX_ALARM_REQUIRED_CORRECT, Math.max(MIN_ALARM_REQUIRED_CORRECT, Math.round(raw)));
}

export const GET = apiRoute(async function GET(request: Request) {
	const payload = alarmDrillFor({
		count: parseCount(request),
		hidden: new URL(request.url).searchParams.getAll("hidden"),
		tz: tzOf(request),
	});
	return Response.json(payload);
});
