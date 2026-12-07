import { apiRoute, readJsonBody } from "@/src/server/api-route";
import { createChat, listChats, titleFromPrompt } from "@/src/server/chats";
import { compactionInFlight } from "@/src/server/compaction";
import { readSettingsRecord } from "@/src/server/route-stores";
import { stores } from "@/src/server/stores";
import { isTurnRunning } from "@/src/server/turn/liveness";
import type { ChatListItem } from "@/src/core";

/** The session picker's list: record-derived summaries (phase, pending
 *  question) + live liveness — a running turn marks the session busy
 *  (contracts.ts ChatListItem; the store can't see liveness, the route is
 *  the merge point). Owner, minimal-color round: background jobs NO LONGER
 *  count — the sidebar's Background agents section is their channel now
 *  (a running spinner per row would double-signal them), so busy means
 *  exactly "a teach turn is in flight". */
export const GET = apiRoute(async function GET() {
	const chats: ChatListItem[] = listChats().map((c) => ({
		...c,
		busy: isTurnRunning(c.id),
		compacting: compactionInFlight(c.id),
	}));
	return Response.json({ chats });
});

export const POST = apiRoute(async function POST(req: Request) {
	const body = (await readJsonBody(req, {})) as { title?: unknown; kind?: unknown; tutorUnit?: unknown };
	const title = typeof body.title === "string" ? body.title : "";
	// Practice sessions (owner, 2026-10-04): kind "practice" marks the
	// record — the practice agent + its tools from turn 1, no extraction.
	const kind = body.kind === "practice" ? "practice" : "chat";
	const chat = createChat(titleFromPrompt(title || "Untitled session"), kind);
	const tutorUnit = typeof body.tutorUnit === "string" ? body.tutorUnit.slice(0, 64) : "";
	if (tutorUnit) stores.chatStore.setTutorUnit(chat.id, tutorUnit);
	// PER-SESSION MODELS (owner, 2026-09-28): a session owns its model +
	// thinking level from birth — stamped verbatim from the STRONG slot,
	// the new-session default. From here the strong slot never reaches
	// this session again: in-session picks write the session's own record
	// (PUT /api/chats/:id/settings). No strong slot configured (fresh BYOK
	// boot) → no stamp; the turn gate's 503 models_not_configured envelope
	// refuses honestly until the setup flow fills the slot.
	// A tutor unit's chat opens on the Cheap slot too — the one for the
	// assistants that grade work — and falls back to Strong. A plain chat
	// opens on Strong and falls back to Cheap.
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
	return Response.json({ id: chat.id, title: chat.title });
});
