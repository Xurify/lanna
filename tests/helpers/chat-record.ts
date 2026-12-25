import type { AssistantMessage, ToolCall, ToolResultMessage, Usage } from "@earendil-works/pi-ai";
import type { LannaMarkerMessage, LannaMessage } from "../../src/core/chat-messages.ts";

type Block = AssistantMessage["content"][number];

let minted = 0;
const next = (kind: string) => `${kind}-${++minted}`;

export function asked(text: string, id = next("learner")): LannaMessage {
	return { id, role: "user", content: text, timestamp: 0 };
}

export function call(name: string, input: ToolCall["arguments"] = {}, id = next("call")): Block & { type: "toolCall" } {
	return { type: "toolCall", id, name, arguments: input };
}

export function usage(input = 0, output = 0): Usage {
	const cost = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 };
	return { input, output, cacheRead: 0, cacheWrite: 0, totalTokens: input + output, cost };
}

export function replied(
	content: string | Block[],
	extra: Partial<AssistantMessage & { id: string }> = {},
): LannaMessage & AssistantMessage {
	const blocks: Block[] = typeof content === "string" ? [{ type: "text", text: content }] : content;
	return {
		id: next("tutor"),
		role: "assistant",
		content: blocks,
		api: "anthropic-messages",
		provider: "anthropic",
		model: "claude-haiku-5-5",
		stopReason: blocks.some((block) => block.type === "toolCall") ? "toolUse" : "stop",
		usage: usage(),
		timestamp: 0,
		...extra,
	};
}

export function resultOf(
	{ id, name }: { id: string; name: string },
	details: ToolResultMessage["details"] = {},
	extra: Partial<ToolResultMessage> = {},
): LannaMessage & ToolResultMessage {
	return {
		id: `result-of-${id}`,
		role: "toolResult",
		toolCallId: id,
		toolName: name,
		content: [{ type: "text", text: "done" }],
		details,
		isError: false,
		timestamp: 0,
		...extra,
	};
}

export function marker(
	customType: LannaMarkerMessage["customType"],
	content = "",
	details: unknown = {},
): LannaMessage {
	return { id: next("marker"), role: "custom", customType, content, details, display: true, timestamp: 0 };
}
