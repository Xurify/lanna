import { apiRoute, readJsonBody, tzOf } from "@/src/server/api-route";
import { languageDay, setLanguageMinutes } from "@/src/server/day-plan";

export const dynamic = "force-dynamic";

export const GET = apiRoute(async function GET(req: Request) {
	return Response.json(languageDay(tzOf(req)));
});

export const PUT = apiRoute(async function PUT(req: Request) {
	const body = (await readJsonBody(req)) as { minutes?: unknown; scope?: unknown } | null;
	const minutes = body?.minutes;
	const scope = body?.scope ?? "daily";
	if (scope !== "daily" && scope !== "today" && scope !== "reset")
		return Response.json({ message: "Invalid plan duration" }, { status: 400 });
	if (
		!minutes ||
		typeof minutes !== "object" ||
		Array.isArray(minutes) ||
		!Object.keys(minutes).length ||
		Object.values(minutes).some((n) => typeof n !== "number" || !Number.isInteger(n) || n < 5 || n > 600)
	) {
		return Response.json({ message: "body must be {minutes: {<language>: <minutes a day>}}" }, { status: 400 });
	}
	return Response.json(setLanguageMinutes(minutes as Record<string, number>, tzOf(req), new Date(), scope));
});
