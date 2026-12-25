import type { ChatSummary } from "@/src/core";

type StartedChat = Pick<ChatSummary, "id" | "title">;

export async function startChat(question: string, kind: ChatSummary["kind"] = "chat"): Promise<StartedChat> {
	const response = await fetch("/api/chats", {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify({ title: question, kind }),
	});
	if (response.ok) return (await response.json()) as StartedChat;
	const { message } = (await response.json().catch(() => ({}))) as { message?: string };
	throw new Error(message || "The chat could not be started. Try again.");
}

export function chatAsking(chatId: string, question: string): string {
	return `/chat/${chatId}?prompt=${encodeURIComponent(question)}`;
}
