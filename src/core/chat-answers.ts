export type ChatVerdict = "right" | "slip" | "wrong" | "dont_know";

export interface ChatAnswer {
	at: string;
	chatId: string;
	verdict: ChatVerdict;
	given: string;
	expected: string;
	focus: string;
	hinted: boolean;
	unprompted?: boolean;
	unit?: string;
}

interface ChatScore {
	asked: number;
	firstTryRight: number;
	misses: string[];
}

type ToolPart = { type: string; input?: unknown; state?: string };

export function completedChatRecord(part: ToolPart): boolean {
	return part.state === undefined || part.state === "output-available";
}

export const CHAT_RECORD_TOOLS: ReadonlySet<string> = new Set(["pose", "grade", "add_to_review", "draw"]);

type ReplyBlock = { type: string; name?: string; text?: string };

export function closesChatReply(content: readonly ReplyBlock[]): boolean {
	const calls = content.filter((b) => b.type === "toolCall");
	return (
		calls.length > 0 &&
		calls.every((b) => b.name !== undefined && CHAT_RECORD_TOOLS.has(b.name)) &&
		content.some((b) => b.type === "text" && (b.text ?? "").trim().length > 0)
	);
}

export function turnHasReplyText(messages: ReadonlyArray<{ role: string; content?: unknown }>): boolean {
	for (let i = messages.length - 1; i >= 0; i--) {
		const message = messages[i]!;
		if (message.role === "user") return false;
		if (
			message.role === "assistant" &&
			Array.isArray(message.content) &&
			(message.content as ReplyBlock[]).some((b) => b.type === "text" && (b.text ?? "").trim().length > 0)
		)
			return true;
	}
	return false;
}

export const REPLY_FIRST =
	"Held until you write your reply first: answer the learner's question in full, then add any practice question at the end, and call this tool after that text in the same message. Never mention saving, committing, or this message to the learner.";

export function chatScore(messages: ReadonlyArray<{ role: string; parts: readonly ToolPart[] }>): ChatScore {
	let pending: "question" | "answer" | null = null;
	let asked = 0;
	let firstTryRight = 0;
	const misses: string[] = [];
	for (const message of messages) {
		if (message.role === "user" && pending === "question") pending = "answer";
		if (message.role !== "assistant") continue;
		for (const part of message.parts) {
			if (!completedChatRecord(part)) continue;
			if (part.type === "tool-pose") {
				pending = "question";
				continue;
			}
			if (part.type !== "tool-grade" || pending !== "answer") continue;
			const input = part.input as
				| { verdict?: ChatVerdict; hinted?: boolean; unprompted?: boolean; focus?: string }
				| undefined;
			if (!input?.verdict || input.unprompted) continue;
			pending = null;
			asked++;
			if ((input.verdict === "right" || input.verdict === "slip") && !input.hinted) firstTryRight++;
			else if (input.focus && !misses.includes(input.focus)) misses.push(input.focus);
		}
	}
	return { asked, firstTryRight, misses };
}

export function questionOpen(messages: ReadonlyArray<{ role: string; parts: readonly ToolPart[] }>): boolean {
	let open = false;
	for (const message of messages) {
		if (message.role !== "assistant") continue;
		for (const part of message.parts) {
			if (!completedChatRecord(part)) continue;
			if (part.type === "tool-pose") open = true;
			if (part.type !== "tool-grade") continue;
			const grade = part.input as { verdict?: ChatVerdict; unprompted?: boolean } | undefined;
			if (!grade?.unprompted) open = grade?.verdict === "wrong";
		}
	}
	return open;
}
