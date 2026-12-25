import { Type } from "typebox";
import { titleFromPrompt, type ChatListItem } from "@/src/core";
import { aiSlot } from "@/src/server/ai-status";
import { apiRoute, readJson } from "@/src/server/api-route";
import { compactionInFlight } from "@/src/server/compaction";
import { isTurnRunning } from "@/src/server/turn/registry";
import { chatStore } from "@/src/server/chats";

const NewChat = Type.Object({
	title: Type.Optional(Type.String()),
	kind: Type.Optional(Type.Union([Type.Literal("chat"), Type.Literal("practice")])),
	tutorUnit: Type.Optional(Type.String({ maxLength: 64 })),
	ephemeral: Type.Optional(Type.Boolean()),
});

export const GET = apiRoute(async () => {
	const chats: ChatListItem[] = chatStore.list().map((chat) => ({
		...chat,
		busy: isTurnRunning(chat.id),
		compacting: compactionInFlight(chat.id),
	}));
	return Response.json({ chats });
});

export const POST = apiRoute(async (request: Request) => {
	const { title = "", ...rest } = await readJson(request, NewChat, "Send a title, and a kind of chat or practice.");
	const isDrill = rest.kind === "practice" || Boolean(rest.tutorUnit);
	const settings = aiSlot(isDrill ? "cheap" : "strong") ?? undefined;
	const chat = chatStore.create(titleFromPrompt(title), { ...rest, settings });
	return Response.json({ id: chat.id, title: chat.title, ephemeral: chat.ephemeral });
});
