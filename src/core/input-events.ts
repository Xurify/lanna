import { newUserMessage, type LannaMessage } from "./chat-messages.ts";

export type ChatInput = { type: "text"; text: string } | { type: "continue" };

export class ChatInputError extends Error {}

export function parseChatInput(input: unknown): ChatInput {
	const { type, text } = (input ?? {}) as { type?: unknown; text?: unknown };
	if (type === "continue") return { type };
	if (type !== "text") throw new ChatInputError("The message was in a form this version does not know.");
	if (typeof text !== "string" || text.trim() === "") throw new ChatInputError("The message was empty.");
	return { type, text };
}

export function messagesFor(input: ChatInput): LannaMessage[] {
	return input.type === "text" ? [newUserMessage(input.text)] : [];
}
