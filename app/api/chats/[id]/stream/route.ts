import { apiRoute } from "@/src/server/api-route";
import { getChat } from "@/src/server/chats";
import { runningTurn, settledTurnResponse } from "@/src/server/turn/registry";
import { piTurnResponse } from "@/src/server/turn/stream";

export const GET = apiRoute(async function GET(
	_req: Request,
	ctx: { params: Promise<{ id: string }> },
): Promise<Response> {
	const { id } = await ctx.params;
	if (!getChat(id)) return Response.json({ error: "Unknown chat" }, { status: 404 });
	const handle = runningTurn(id);
	if (!handle) return settledTurnResponse(id);
	return piTurnResponse(handle);
});
