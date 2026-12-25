import type { AgentMessage } from "@earendil-works/pi-agent-core";
import type { AssistantMessage, ToolResultMessage, UserMessage } from "@earendil-works/pi-ai";

type MarkerKind = "compaction" | "own-reply-check";

// Records saved before 2026-12 still hold these kinds; nothing writes them now.
type RetiredMarkerKind =
	| "practice-thinking"
	| "practice-next"
	| "problem-dismissed"
	| "subagent-steer"
	| "subagent-abort"
	| "probe-handoff"
	| "graph-context"
	| "plan-block";

export interface LannaMarkerMessage {
	id: string;
	role: "custom";
	customType: MarkerKind | RetiredMarkerKind;
	content: string;
	display: boolean;
	details: unknown;
	timestamp: number;
}

declare module "@earendil-works/pi-agent-core" {
	interface CustomAgentMessages {
		lannaMarker: LannaMarkerMessage;
	}
}

export type LannaMessage = { id: string } & (UserMessage | AssistantMessage | ToolResultMessage | LannaMarkerMessage);

export function asAgentMessages(messages: readonly LannaMessage[]): AgentMessage[] {
	return [...messages] as AgentMessage[];
}

export function newMessageId(): string {
	const created = Date.now().toString(36);
	const [random] = crypto.randomUUID().split("-");
	return ["msg", created, random].join("_");
}

export function newUserMessage(text: string): LannaMessage & UserMessage {
	return { role: "user", id: newMessageId(), timestamp: Date.now(), content: text };
}

export const SEND_TO_USER_TOOL = "send_to_user";

type MaybeCall = { type?: unknown; name?: unknown; arguments?: { message?: unknown } | null } | null | undefined;

export function sendToUserText(block: unknown): string | undefined {
	const call = block as MaybeCall;
	if (call?.type !== "toolCall" || call.name !== SEND_TO_USER_TOOL) return undefined;
	const message = call.arguments?.message;
	return isWritten(message) ? message : undefined;
}

export function userFacingTextOf(content: unknown, failedOutputCalls?: ReadonlySet<string>): string[] {
	if (isWritten(content)) return [content];
	if (!Array.isArray(content)) return [];
	return content.flatMap((block: { type?: string; id?: string; text?: unknown } | null) => {
		if (block?.type === "text") return isWritten(block.text) ? [block.text] : [];
		if (block?.id !== undefined && failedOutputCalls?.has(block.id)) return [];
		return sendToUserText(block) ?? [];
	});
}

function isWritten(value: unknown): value is string {
	return typeof value === "string" && value.trim() !== "";
}

export function failedOutputCallIds(messages: readonly LannaMessage[]): ReadonlySet<string> {
	return new Set(messages.flatMap(failedOutputCallsOf));
}

function failedOutputCallsOf(message: LannaMessage): string[] {
	if (message.role === "toolResult")
		return message.isError && message.toolName === SEND_TO_USER_TOOL ? [message.toolCallId] : [];
	if (message.role !== "assistant" || !cutShort(message)) return [];
	return message.content.flatMap((block) =>
		block.type === "toolCall" && block.name === SEND_TO_USER_TOOL ? [block.id] : [],
	);
}

export function cutShort(message: AssistantMessage): boolean {
	return message.stopReason === "error" || message.stopReason === "aborted";
}
