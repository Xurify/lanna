import { apiRoute, readJsonBody, tzOf } from "@/src/server/api-route";
import { languageDay, setLanguageMinutes } from "@/src/server/day-plan";

export const dynamic = "force-dynamic";

export const GET = apiRoute(async function GET(req: Request) {
	return Response.json(languageDay(tzOf(req)));
});

export const PUT = apiRoute(async function PUT(req: Request) {
	const body = (await readJsonBody(req)) as { minutes?: unknown } | null;
	const minutes = body?.minutes;
	if (!minutes || typeof minutes !== "object" || Array.isArray(minutes)) {
		return Response.json({ message: "body must be {minutes: {<language>: <minutes a day>}}" }, { status: 400 });
	}
	return Response.json(setLanguageMinutes(minutes as Record<string, number>, tzOf(req)));
});
