import { apiRoute } from "@/src/server/api-route";
import { chatOr404 } from "@/src/server/chats";
import { runningTurn, settledTurnResponse } from "@/src/server/turn/registry";
import { piTurnResponse } from "@/src/server/turn/stream";

export const GET = apiRoute(async (_request: Request, { params }: { params: Promise<{ id: string }> }) => {
	const { id } = chatOr404((await params).id);
	const turn = runningTurn(id);
	return turn ? piTurnResponse(turn) : settledTurnResponse(id);
});
