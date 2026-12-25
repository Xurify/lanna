import type { Message } from "@earendil-works/pi-ai";
import { REPLY_FIRST } from "../core/chat-answers.ts";
import { newMessageId, type LannaMarkerMessage } from "../core/chat-messages.ts";
import { OWN_REPLY_NOTE } from "../core/slovak-check.ts";

export type NoteLearnerText = (text: string) => string | null;
export type CheckReply = (reply: string, learnerText: string) => string | null;

function textOf(content: unknown): string {
	if (typeof content === "string") return content;
	if (!Array.isArray(content)) return "";
	return content
		.flatMap((part) => (part?.type === "text" && typeof part.text === "string" ? [part.text] : []))
		.join("\n");
}

export function ownSlipOf(
	messages: ReadonlyArray<{ role: string; content?: unknown }>,
	check: CheckReply,
): string | null {
	const askedAt = messages.findLastIndex((message) => message.role === "user");
	if (askedAt < 0) return null;
	const sinceAsked = messages.slice(askedAt + 1);
	const alreadyTold = sinceAsked.some(
		(message) =>
			(message.role === "toolResult" || message.role === "custom") && textOf(message.content).includes(OWN_REPLY_NOTE),
	);
	if (alreadyTold) return null;
	const reply = sinceAsked.filter((message) => message.role === "assistant").map((message) => textOf(message.content));
	return check(reply.join("\n"), textOf(messages[askedAt]!.content));
}

export function ownReplyMarker(slip: string): LannaMarkerMessage {
	return {
		id: newMessageId(),
		role: "custom",
		customType: "own-reply-check",
		content: slip,
		display: false,
		details: null,
		timestamp: Date.now(),
	};
}

export function withLearnerNotes(messages: Message[], noteFor: NoteLearnerText): Message[] {
	return messages.map((message) => {
		if (message.role !== "user") return message;
		const text = textOf(message.content);
		const note = text && !text.startsWith(OWN_REPLY_NOTE) ? noteFor(text) : null;
		if (!note) return message;
		return typeof message.content === "string"
			? { ...message, content: `${message.content}\n\n${note}` }
			: { ...message, content: [...message.content, { type: "text", text: note }] };
	});
}

export function askingForTheReply(messages: Message[]): Message[] {
	const askedAt = messages.findLastIndex((message) => message.role === "user");
	const refusedPose = messages
		.slice(askedAt + 1)
		.findLast(
			(message) =>
				message.role === "toolResult" &&
				message.toolName === "pose" &&
				message.isError &&
				textOf(message.content).includes(REPLY_FIRST),
		);
	if (!refusedPose) return messages;
	return [
		...messages,
		{
			role: "system",
			content:
				"The learner saw no reply or question. Answer their original request in full now. Skip the quiz this turn.",
			toolsRemoved: [{ name: "pose" }],
			timestamp: refusedPose.timestamp,
		},
	];
}
