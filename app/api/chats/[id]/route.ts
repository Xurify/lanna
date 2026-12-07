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
	// turnInFlight lets a returning client re-attach to a running turn
	// (the turn's write-ahead + liveness — see src/server/turn/liveness.ts).
	// Wave D (owner-approved 2026-09-26): the record's messages are native
	// agent history, served VERBATIM — the client derives its view
	// (core/view.ts projectView). turnInFlight lets a returning client
	// re-attach to a running turn.
	return Response.json({
		...chat,
		messages: chat.messages,
		pricing: sessionCost(chat),
		turnInFlight: isTurnRunning(id),
		// Also reaches idle views that missed the failing turn's stream.
		turnError: turnFailure(id),
		compacting: compactionInFlight(id),
	});
});

/**
 * Rename (2026-09-17): the header's click-to-edit title commits here.
 * Validation is a single rule — a non-empty string after trim (the store's
 * "Untitled session" floor is never reached from this route). updatedAt is
 * deliberately NOT bumped: a rename must not reorder the sidebar (same
 * rule as the settings PUT).
 */
export const PUT = apiRoute(async function PUT(req: Request, { params }: { params: Promise<{ id: string }> }) {
	const { id } = await params;
	if (!getChat(id)) return Response.json({ error: "Not found" }, { status: 404 });
	const body = (await readJsonBody(req)) as { title?: unknown; archived?: unknown } | null;
	if (typeof body?.archived === "boolean" && body.title === undefined) {
		const record = stores.chatStore.setArchived(id, body.archived);
		return Response.json({ archived: !!record.archivedAt });
	}
	if (typeof body?.title !== "string" || body.title.trim() === "") {
		return Response.json({ error: "title must be a non-empty string" }, { status: 400 });
	}
	const title = body.title.trim();
	const record = stores.chatStore.renameChat(id, title);
	return Response.json({ title: record.title });
});

/**
 * DELETE /api/chats/[id] — session deletion (owner rulings 2026-09-22/23).
 * Gates are the server orchestration's (server/chats.ts deleteChatSession):
 * 409 while a turn is running — retryable.
 */
export const DELETE = apiRoute(async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
	const { id } = await params;
	const outcome = deleteChatSession(id);
	if (!outcome.ok) {
		return Response.json({ error: outcome.error, code: outcome.code }, { status: outcome.status });
	}
	return Response.json({ ok: true });
});
