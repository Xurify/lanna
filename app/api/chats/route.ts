import { apiRoute, readJsonBody } from "@/src/server/api-route";
import { createChat, listChats, titleFromPrompt } from "@/src/server/chats";
import { compactionInFlight } from "@/src/server/compaction";
import { readSettingsRecord } from "@/src/server/route-stores";
import { stores } from "@/src/server/stores";
import { isTurnRunning } from "@/src/server/turn/liveness";
import type { ChatListItem } from "@/src/core";

export const GET = apiRoute(async function GET() {
	const chats: ChatListItem[] = listChats().map((c) => ({
		...c,
		busy: isTurnRunning(c.id),
		compacting: compactionInFlight(c.id),
	}));
	return Response.json({ chats });
});

export const POST = apiRoute(async function POST(req: Request) {
	const body = (await readJsonBody(req, {})) as {
		title?: unknown;
		kind?: unknown;
		tutorUnit?: unknown;
		ephemeral?: unknown;
	};
	const title = typeof body.title === "string" ? body.title : "";
	const kind = body.kind === "practice" ? "practice" : "chat";
	const ephemeral = body.ephemeral === true;
	const chat = createChat(
		titleFromPrompt(title || "Untitled session"),
		kind,
		ephemeral ? { ephemeral: true } : undefined,
	);
	const tutorUnit = typeof body.tutorUnit === "string" ? body.tutorUnit.slice(0, 64) : "";
	if (tutorUnit) stores.chatStore.setTutorUnit(chat.id, tutorUnit);
	const models = readSettingsRecord()?.models;
	const opensOnCheap = (kind === "practice" || tutorUnit !== "") && !!models?.cheap?.model;
	const slot =
		(opensOnCheap
			? models?.cheap
			: (models?.strong ?? (kind === "chat" && tutorUnit === "" ? models?.cheap : undefined))) ?? null;
	if (slot?.model) {
		stores.chatStore.saveSettings(chat.id, {
			model: { provider: slot.model.provider, id: slot.model.id },
			...(slot.thinkingLevel && { thinkingLevel: slot.thinkingLevel }),
		});
	}
	return Response.json({ id: chat.id, title: chat.title, ...(ephemeral ? { ephemeral: true } : {}) });
});
