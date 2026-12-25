import { chatStore } from "../store/chats.ts";
import { deletePastJobsForChat } from "../store/jobs.ts";
import { ApiError } from "./api-route.ts";
import { clearTurnFailure, isTurnRunning } from "./turn/registry.ts";

export { chatStore };

export function chatOr404(id: string) {
	const chat = chatStore.get(id);
	if (!chat) throw new ApiError(404, "No such chat.");
	return chat;
}

export function deleteChat(id: string): void {
	chatOr404(id);
	if (isTurnRunning(id))
		throw new ApiError(409, "The tutor is still writing in this chat. Delete it when the reply ends.");
	deletePastJobsForChat(id);
	chatStore.trash(id);
	clearTurnFailure(id);
}
