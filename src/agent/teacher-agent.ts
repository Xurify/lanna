import { Agent } from "@earendil-works/pi-agent-core";
import type { AgentEvent, AgentMessage, AgentTool } from "@earendil-works/pi-agent-core";
import { providerEventObserver } from "./provider-events.ts";
import type { Message, Usage } from "@earendil-works/pi-ai";
import { APP_IDENTITY, type PiEngine } from "./models.ts";
import { effectivePromptSegments } from "./prompt-segments.ts";
import { learnerProfileSegment } from "./learner-profile.ts";
import { chatTools, type ChatToolContext } from "./tools/chat.ts";
import { filterToggleableTools, type EnabledTools } from "../core/pending.ts";
import { toLlmMessages } from "../core/model-context.ts";
import { closesChatReply, REPLY_FIRST, turnHasReplyText } from "../core/chat-answers.ts";
import { activeProfile } from "../../config.ts";
import { OWN_REPLY_NOTE } from "../core/slovak-check.ts";
import { newMessageId, type LannaMarkerMessage } from "../core/chat-messages.ts";

export interface ComposeOptions {
	conversation?: boolean;
}

const TUTOR_ONLY_SEGMENT = /^chat\//;

export function composeInstructions(
	kind: "chat" = "chat",
	switches?: Record<string, boolean>,
	options: ComposeOptions = {},
): string {
	const segments = effectivePromptSegments(kind, switches ?? {}).filter(
		(s) => !options.conversation || !TUTOR_ONLY_SEGMENT.test(s.path),
	);
	return segments
		.map((s) => (s.enabled ? s.overrideText! : s.sourceText))
		.map((t) => t.trim())
		.filter(Boolean)
		.join("\n\n---\n\n");
}

const composedInstructionsCache = new Map<string, string>();

function getComposedInstructions(kind: "chat", options: ComposeOptions): string {
	const key = `${kind}:${activeProfile()}:${options.conversation ? "conversation" : "tutor"}`;
	let cached = composedInstructionsCache.get(key);
	if (!cached) {
		cached = composeInstructions(kind, undefined, options);
		composedInstructionsCache.set(key, cached);
	}
	return cached;
}

export type StepUsageCollector = (usage: Usage) => void;

export interface AgentBuildOptions {
	engine?: PiEngine;
	messages?: AgentMessage[];
	onUsage?: StepUsageCollector;
	tools?: Record<string, AgentTool<any>>;
	toolToggles?: EnabledTools;
	promptSwitches?: Record<string, boolean>;
	chatId?: string;
	noteLearnerText?: (text: string) => string | null;
	checkReply?: (reply: string, learnerText: string) => string | null;
	appContent?: string;
	conversation?: boolean;
}

function makeTurnStopper(sentBack: ReadonlySet<string>) {
	return (context: {
		message: { content: Array<{ type: string; id?: string; name?: string; text?: string }> };
		toolResults: Array<{ toolCallId: string; isError?: boolean }>;
	}): boolean => {
		if (context.toolResults.some((r) => sentBack.has(r.toolCallId))) return false;
		if (closesChatReply(context.message.content)) {
			const failed = context.toolResults
				.filter((r) => r.isError)
				.map((r) => context.message.content.find((c) => c.id === r.toolCallId)?.name ?? r.toolCallId);
			if (failed.length)
				console.warn(`[chat] reply kept, record call failed and was not retried: ${failed.join(", ")}`);
			return true;
		}
		return false;
	};
}

function baseAgentOptions(opts: AgentBuildOptions, tools: AgentTool<any, any>[]) {
	const engine = opts.engine;
	if (!engine) throw new Error("no configured model for the chat agent — set your model slots (settings → models)");
	const sentBack = new Set<string>();
	const stopper = makeTurnStopper(sentBack);
	const profile = learnerProfileSegment();
	const composeOptions = { conversation: opts.conversation };
	const composed = opts.promptSwitches
		? composeInstructions("chat", opts.promptSwitches, composeOptions)
		: getComposedInstructions("chat", composeOptions);
	const systemPrompt = [composed, opts.appContent, profile].filter(Boolean).join("\n\n---\n\n");
	const providerEvents = opts.chatId ? providerEventObserver(opts.chatId, "chat") : undefined;
	const agent = new Agent({
		identity: APP_IDENTITY,
		sessionId: opts.chatId,
		initialState: {
			systemPrompt,
			model: engine.model,
			thinkingLevel: engine.level,
			tools,
			messages: opts.messages ?? [],
		},
		streamFn: engine.streamFn,
		...(providerEvents ? { onProviderStreamEvent: providerEvents } : {}),
		// In pi, finishTurn returning { action: "end" } exits before the steering queue is polled.
		// Returning undefined keeps the normal turn scheduling.
		finishTurn: (turn) => {
			if (stopper(turn)) return { action: "end" };
			if (!opts.checkReply || turn.message.content.some((c) => c.type === "toolCall")) return undefined;
			const slip = ownSlipOf(turn.context.messages, opts.checkReply);
			if (slip) agent.followUp(ownReplyMarker(slip));
			return undefined;
		},
		beforeToolCall: async ({ toolCall, assistantMessage, context }) => {
			if (toolCall.name !== "pose" && toolCall.name !== "grade") return undefined;
			const turn =
				context.messages.at(-1) === assistantMessage ? context.messages : [...context.messages, assistantMessage];
			if (!turnHasReplyText(turn)) return { block: true, reason: REPLY_FIRST };
			const slip = opts.checkReply ? ownSlipOf(turn, opts.checkReply) : null;
			if (!slip) return undefined;
			sentBack.add(toolCall.id);
			return { block: true, reason: slip };
		},
		// In pi, steeringMode "all" delivers every queued message at one turn boundary.
		steeringMode: "all",
		// pi's convertToLlm contract requires that it never throws.
		convertToLlm: (messages) => {
			const transcript = toLlmMessages(messages);
			const annotated = opts.noteLearnerText ? withLearnerNotes(transcript, opts.noteLearnerText) : transcript;
			return recoverMissingReply(annotated);
		},
	});
	if (opts.onUsage) {
		agent.subscribe((event: AgentEvent) => {
			if (event.type === "message_end" && event.message.role === "assistant" && "usage" in event.message) {
				if (event.message.stopReason === "aborted") return;
				opts.onUsage!(event.message.usage);
			}
		});
	}
	return agent;
}

function recoverMissingReply(messages: Message[]): Message[] {
	for (let i = messages.length - 1; i >= 0; i--) {
		const message = messages[i]!;
		if (message.role === "user") break;
		if (message.role !== "toolResult" || message.toolName !== "pose" || !message.isError) continue;
		if (!textOf(message.content).includes(REPLY_FIRST)) continue;
		return [
			...messages,
			{
				role: "system",
				content:
					"The learner saw no reply or question. Answer their original request in full now. Skip the quiz this turn.",
				toolsRemoved: [{ name: "pose" }],
				timestamp: message.timestamp,
			},
		];
	}
	return messages;
}

function ownReplyMarker(slip: string): LannaMarkerMessage {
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

function textOf(content: unknown): string {
	if (typeof content === "string") return content;
	if (!Array.isArray(content)) return "";
	return content
		.flatMap((part) => (part?.type === "text" && typeof part.text === "string" ? [part.text] : []))
		.join("\n");
}

export function ownSlipOf(
	messages: ReadonlyArray<{ role: string; content?: unknown }>,
	check: (reply: string, learnerText: string) => string | null,
): string | null {
	const reply: string[] = [];
	for (let i = messages.length - 1; i >= 0; i--) {
		const message = messages[i]!;
		if (message.role === "user") return check(reply.reverse().join("\n"), textOf(message.content));
		if (
			(message.role === "toolResult" || message.role === "custom") &&
			textOf(message.content).includes(OWN_REPLY_NOTE)
		)
			return null;
		if (message.role === "assistant") reply.push(textOf(message.content));
	}
	return null;
}

export function withLearnerNotes(messages: Message[], note: (text: string) => string | null): Message[] {
	return messages.map((message) => {
		if (message.role !== "user") return message;
		if (typeof message.content === "string") {
			if (message.content.startsWith(OWN_REPLY_NOTE)) return message;
			const extra = note(message.content);
			return extra ? { ...message, content: `${message.content}\n\n${extra}` } : message;
		}
		const text = message.content.flatMap((part) => (part.type === "text" ? [part.text] : [])).join("\n");
		const extra = text && !text.startsWith(OWN_REPLY_NOTE) ? note(text) : null;
		return extra ? { ...message, content: [...message.content, { type: "text" as const, text: extra }] } : message;
	});
}

const TUTOR_ONLY_TOOLS = ["pose", "grade", "draw"];

export function createChatAgent(ctx: ChatToolContext, opts: AgentBuildOptions = {}) {
	const all = opts.tools ?? filterToggleableTools(chatTools(ctx), opts.toolToggles);
	const tools = opts.conversation
		? Object.fromEntries(Object.entries(all).filter(([name]) => !TUTOR_ONLY_TOOLS.includes(name)))
		: all;
	return baseAgentOptions(opts, Object.values(tools));
}

export type ChatAgent = ReturnType<typeof createChatAgent>;
export type TeachingAgent = ChatAgent;
