import { Type } from "typebox";
import { apiRoute, readJson } from "@/src/server/api-route";
import { chatOr404, chatStore, deleteChat } from "@/src/server/chats";
import { compactionInFlight } from "@/src/server/compaction";
import { isTurnRunning, turnFailure } from "@/src/server/turn/registry";

type Context = { params: Promise<{ id: string }> };

const Change = Type.Union([
	Type.Object({ title: Type.String({ pattern: "\\S" }) }),
	Type.Object({ archived: Type.Boolean() }),
	Type.Object({ ephemeral: Type.Boolean() }),
]);

export const GET = apiRoute(async (_request: Request, { params }: Context) => {
	const chat = chatOr404((await params).id);
	return Response.json({
		...chat,
		turnInFlight: isTurnRunning(chat.id),
		turnError: turnFailure(chat.id),
		compacting: compactionInFlight(chat.id),
	});
});

export const PUT = apiRoute(async (request: Request, { params }: Context) => {
	const { id } = chatOr404((await params).id);
	const change = await readJson(request, Change, "Send a title, archived or ephemeral.");
	if ("title" in change) return Response.json({ title: chatStore.rename(id, change.title).title });
	if ("archived" in change) chatStore.archive(id, change.archived);
	else chatStore.keep(id, !change.ephemeral);
	return Response.json(change);
});

export const DELETE = apiRoute(async (_request: Request, { params }: Context) => {
	deleteChat((await params).id);
	return Response.json({ ok: true });
});
