import { titleFromPrompt } from "../core/title.ts";
import { deletePastJobsForChat } from "../store/jobs.ts";
import { stores } from "./stores.ts";
import { isTurnRunning } from "./turn/liveness.ts";
import { clearTurnFailure } from "./turn/registry.ts";
import { discardChatSteers } from "./steers.ts";

export const { createChat, getChat, listChats } = stores.chatStore;
export { restoreChat, trashedChat } from "../store/chats.ts";
export { titleFromPrompt };

type ChatDeleteOutcome =
	| { ok: false; status: 404; code: "not_found"; error: string }
	| { ok: false; status: 409; code: "turn_in_flight"; error: string }
	| { ok: true };

export function deleteChatSession(chatId: string): ChatDeleteOutcome {
	if (!stores.chatStore.getChat(chatId)) {
		return { ok: false, status: 404, code: "not_found", error: "No such session" };
	}
	if (isTurnRunning(chatId)) {
		return {
			ok: false,
			status: 409,
			code: "turn_in_flight",
			error: "A turn is running in this session — try again when it finishes",
		};
	}
	deletePastJobsForChat(chatId);
	if (stores.chatStore.deleteChat(chatId)) {
		discardChatSteers(chatId);
		clearTurnFailure(chatId);
	}
	return { ok: true };
}
