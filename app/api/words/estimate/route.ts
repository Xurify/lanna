import { apiRoute, tzOf } from "@/src/server/api-route";
import { recordEstimateDay } from "@/src/server/word-estimate";

export const dynamic = "force-dynamic";

export const GET = apiRoute(async function GET(req: Request) {
	const tz = tzOf(req);
	return Response.json(recordEstimateDay(new Date(), tz));
});
