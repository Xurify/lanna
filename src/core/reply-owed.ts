import type { ToolResultMessage } from "@earendil-works/pi-ai";
import { closesChatReply } from "./chat-answers.ts";
import type { LannaMessage } from "./chat-messages.ts";
import { isRetiredExercise } from "./past-exercises.ts";

export function replyOwed(messages: readonly LannaMessage[]): boolean {
	const results: ToolResultMessage[] = [];
	for (const message of messages.toReversed()) {
		if (message.role === "toolResult") {
			results.push(message);
			continue;
		}
		if (message.role !== "assistant" || results.length === 0) return false;
		if (results.some((result) => isRetiredExercise(result.toolName)) || closesChatReply(message.content)) return false;
		const answered = new Set(results.map((result) => result.toolCallId));
		return message.content.every((block) => block.type !== "toolCall" || answered.has(block.id));
	}
	return false;
}
