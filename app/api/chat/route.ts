import { apiRoute } from "@/src/server/api-route";
import { handleChatRequest } from "@/src/server/turn/request";

export const POST = apiRoute(async function POST(req: Request) {
	return handleChatRequest(req);
});
