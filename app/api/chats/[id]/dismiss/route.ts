import { apiRoute, readJsonBody } from "@/src/server/api-route";
import { getChat } from "@/src/server/chats";
import { stores } from "@/src/server/stores";
import { parkDismissal } from "@/src/server/turn/dismissals";
import { isTurnRunning } from "@/src/server/turn/liveness";
import { ChatInputError, dismissAppends, emit, parseDismissInput } from "@/src/core";

export const POST = apiRoute(async function POST(
	req: Request,
	ctx: { params: Promise<{ id: string }> },
): Promise<Response> {
	const { id } = await ctx.params;
	const chat = getChat(id);
	if (!chat) return Response.json({ error: "Unknown chat" }, { status: 404 });

	let input;
	try {
		const body = (await readJsonBody(req)) as { input?: unknown } | null;
		input = parseDismissInput(body?.input ?? null);
	} catch (err) {
		if (err instanceof ChatInputError) return Response.json({ error: err.message }, { status: 400 });
		throw err;
	}

	if (isTurnRunning(id)) {
		parkDismissal(id, input);
		return Response.json({ ok: true, parked: true }, { status: 202 });
	}

	let appends;
	try {
		appends = dismissAppends(chat, input);
	} catch (err) {
		if (err instanceof ChatInputError) return Response.json({ error: err.message }, { status: 400 });
		throw err;
	}

	const merged = [...chat.messages, ...appends];
	stores.chatStore.saveMessages(id, merged);
	emit("record-changed", { chatId: id });
	return Response.json({ ok: true });
});
