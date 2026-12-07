import { apiRoute, tzOf } from "@/src/server/api-route";
import { dayLog, dayLogDays } from "@/src/server/daylog";

export const dynamic = "force-dynamic";

export const GET = apiRoute(async function GET(req: Request) {
	const q = new URL(req.url).searchParams;
	const tz = tzOf(req) ?? 0;
	const given = q.get("day");
	const today = new Date(Date.now() - tz * 60_000).toISOString().slice(0, 10);
	const day = given && /^\d{4}-\d{2}-\d{2}$/.test(given) ? given : today;
	const list = Number(q.get("list"));
	if (Number.isInteger(list) && list > 0)
		return Response.json({ today, days: dayLogDays(today, tz, Math.min(list, 120)) });
	return Response.json(dayLog(day, tz));
});
