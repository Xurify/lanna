import type { AssistantMessage, ToolResultMessage, UserMessage } from "@earendil-works/pi-ai";
import {
	cutShort,
	SEND_TO_USER_TOOL,
	sendToUserText,
	type LannaMarkerMessage,
	type LannaMessage,
} from "./chat-messages.ts";
import { activeCompactionOf } from "./compaction.ts";
import { isRetiredExercise, pastExercise } from "./past-exercises.ts";

export interface LannaViewPart extends Record<string, unknown> {
	type: string;
	id?: string;
	text?: string;
	state?: ToolState | "done";
	toolCallId?: string;
	input?: unknown;
	output?: unknown;
	errorText?: string;
}

type ToolState = "input-streaming" | "input-available" | "output-available" | "output-error";

export interface LannaViewMessage {
	id: string;
	role: "user" | "assistant";
	parts: LannaViewPart[];
}

export interface LiveExecution {
	isError: boolean;
	output?: unknown;
	errorText?: string;
}

interface LiveTurn {
	executions: ReadonlyMap<string, LiveExecution>;
	inFlight: boolean;
	streamingIds: ReadonlySet<string>;
}

type AssistantRecord = LannaMessage & AssistantMessage;
type ToolCall = Extract<AssistantMessage["content"][number], { type: "toolCall" }>;

const TOOL_FAILED = "The tool call failed.";

export function projectView(messages: readonly LannaMessage[], live?: LiveTurn): LannaViewMessage[] {
	const summary = activeCompactionOf(messages);
	const views: LannaViewMessage[] = [];
	for (const [index, message] of messages.entries()) {
		if (summary?.details.firstKeptMessageId === message.id) views.push(summaryLine(summary));
		if (message.role === "user") views.push(learnerView(message));
		else if (message.role === "custom") views.push(...markerViews(message));
		else if (message.role === "assistant") {
			const parts = new TutorParts(messages, index, live).of(message);
			const open = views.at(-1);
			if (parts.length === 0) continue;
			if (open?.role === "assistant") open.parts.push(...parts);
			else views.push({ id: message.id, role: "assistant", parts });
		}
	}
	return views;
}

function learnerView(message: LannaMessage & UserMessage): LannaViewMessage {
	const blocks =
		typeof message.content === "string" ? [{ type: "text" as const, text: message.content }] : message.content;
	return {
		id: message.id,
		role: "user",
		parts: blocks.flatMap((block) => (block.type === "text" ? [writtenPart(block.text)] : [])),
	};
}

function markerViews(marker: LannaMarkerMessage): LannaViewMessage[] {
	if (marker.customType !== "practice-thinking") return [];
	const { text } = (marker.details ?? {}) as { text?: string };
	return text ? [{ id: marker.id, role: "user", parts: [writtenPart(text)] }] : [];
}

function summaryLine(summary: LannaMarkerMessage): LannaViewMessage {
	return { id: `summary_${summary.id}`, role: "user", parts: [{ type: "data-summary" }] };
}

function writtenPart(text: string, id?: string): LannaViewPart {
	return { type: "text", state: "done", text, ...(id !== undefined && { id }) };
}

class TutorParts {
	private readonly results: ReadonlyMap<string, ToolResultMessage>;

	constructor(
		private readonly messages: readonly LannaMessage[],
		private readonly index: number,
		private readonly live: LiveTurn | undefined,
	) {
		this.results = resultsAfter(messages, index);
	}

	of(message: AssistantRecord): LannaViewPart[] {
		const streaming = this.live?.streamingIds.has(message.id) === true;
		const thoughts: LannaViewPart[] = [];
		const said: LannaViewPart[] = [];
		for (const block of message.content) {
			if (block.type === "thinking") thoughts.push(thoughtPart(message.id, thoughts.length, block.thinking));
			else if (block.type === "text") said.push(writtenPart(block.text, textId(message.id, said)));
			else said.push(...this.callParts(message, block, streaming, textId(message.id, said)));
		}
		if (streaming && thoughts.length + said.length === 0) return [thoughtPart(message.id, 0, "")];
		return [...thoughts, ...said];
	}

	private callParts(message: AssistantRecord, call: ToolCall, streaming: boolean, id: string): LannaViewPart[] {
		const part = {
			type: `tool-${call.name}`,
			toolCallId: call.id,
			input: call.arguments,
			...this.stateOf(call, streaming),
		};
		if (call.name === SEND_TO_USER_TOOL) {
			if (cutShort(message)) return [];
			if (part.state === "output-error") return [part];
			const text = sendToUserText(call);
			return text === undefined ? [] : [writtenPart(text, id)];
		}
		if (!isRetiredExercise(call.name)) return [part];
		const exercise = pastExercise(call, this.results.get(call.id), this.messages.slice(0, this.index + 1));
		return exercise ? [{ type: "past-exercise", heading: exercise.heading, text: exercise.text }] : [];
	}

	private stateOf(call: ToolCall, streaming: boolean): Pick<LannaViewPart, "state" | "output" | "errorText"> {
		const outcome = settledOutcome(this.results.get(call.id)) ?? this.live?.executions.get(call.id);
		if (!outcome) return { state: streaming ? "input-streaming" : "input-available" };
		if (outcome.isError) return { state: "output-error", errorText: outcome.errorText ?? TOOL_FAILED };
		return { state: "output-available", output: outcome.output };
	}
}

function thoughtPart(messageId: string, position: number, text: string): LannaViewPart {
	return { type: "reasoning", id: `${messageId}-r${position}`, state: "done", text };
}

function textId(messageId: string, before: readonly LannaViewPart[]): string {
	return `${messageId}-t${before.filter((part) => part.type === "text").length}`;
}

function settledOutcome(result: ToolResultMessage | undefined): LiveExecution | undefined {
	if (!result) return undefined;
	const written = result.content.find((block) => block.type === "text");
	return { isError: result.isError, output: result.details, errorText: written?.text };
}

// Some providers number tool calls from zero in every response, so an id belongs only to the message just before its result.
function resultsAfter(messages: readonly LannaMessage[], index: number): Map<string, ToolResultMessage> {
	const results = new Map<string, ToolResultMessage>();
	for (let next = index + 1; next < messages.length; next++) {
		const message = messages[next]!;
		if (message.role === "assistant") break;
		if (message.role === "toolResult") results.set(message.toolCallId, message);
	}
	return results;
}
