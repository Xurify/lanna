import { apiRoute, readJsonBody } from "@/src/server/api-route";
import { deleteChatSession, getChat } from "@/src/server/chats";
import { compactionInFlight } from "@/src/server/compaction";
import { sessionCost } from "@/src/server/pricing";
import { stores } from "@/src/server/stores";
import { isTurnRunning } from "@/src/server/turn/liveness";
import { turnFailure } from "@/src/server/turn/registry";

export const GET = apiRoute(async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
	const { id } = await params;
	const chat = getChat(id);
	if (!chat) return Response.json({ error: "Not found" }, { status: 404 });
	return Response.json({
		...chat,
		messages: chat.messages,
		pricing: sessionCost(chat),
		turnInFlight: isTurnRunning(id),
		turnError: turnFailure(id),
		compacting: compactionInFlight(id),
	});
});

export const PUT = apiRoute(async function PUT(req: Request, { params }: { params: Promise<{ id: string }> }) {
	const { id } = await params;
	if (!getChat(id)) return Response.json({ error: "Not found" }, { status: 404 });
	const body = (await readJsonBody(req)) as { title?: unknown; archived?: unknown; ephemeral?: unknown } | null;
	if (typeof body?.archived === "boolean" && body.title === undefined) {
		const record = stores.chatStore.setArchived(id, body.archived);
		return Response.json({ archived: !!record.archivedAt });
	}
	if (typeof body?.ephemeral === "boolean" && body.title === undefined) {
		const record = stores.chatStore.setEphemeral(id, body.ephemeral);
		return Response.json({ ephemeral: !!record.ephemeral });
	}
	if (typeof body?.title !== "string" || body.title.trim() === "") {
		return Response.json({ error: "title must be a non-empty string" }, { status: 400 });
	}
	const title = body.title.trim();
	const record = stores.chatStore.renameChat(id, title);
	return Response.json({ title: record.title });
});

export const DELETE = apiRoute(async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
	const { id } = await params;
	const outcome = deleteChatSession(id);
	if (!outcome.ok) {
		return Response.json({ error: outcome.error, code: outcome.code }, { status: outcome.status });
	}
	return Response.json({ ok: true });
});
