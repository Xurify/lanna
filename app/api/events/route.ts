import { apiRoute } from "@/src/server/api-route";
import { eventsResponse } from "@/src/server/events-stream";

export const dynamic = "force-dynamic";

export const GET = apiRoute(function GET(): Response {
	return eventsResponse({ initialPing: true });
});
