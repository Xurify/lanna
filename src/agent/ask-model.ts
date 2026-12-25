import { randomUUID } from "node:crypto";
import { Agent, type AgentMessage, type AgentTool } from "@earendil-works/pi-agent-core";
import type { AssistantMessage, Usage } from "@earendil-works/pi-ai";
import type { ModelRole } from "../../config.ts";
import { APP_IDENTITY, piEngineFor, type PiEngine } from "./models.ts";
import { providerEventObserver } from "./provider-events.ts";

interface ModelRequest {
	role: ModelRole;
	engine?: PiEngine;
	systemPrompt: string;
	messages?: AgentMessage[];
	prompt?: string;
	tools?: AgentTool<any>[];
	maxTurns: number;
	abortSignal?: AbortSignal;
	chatId?: string;
	onUsage?: (usage: Usage) => void;
	onToolStart?: (toolName: string, input: unknown) => void;
	onPartialText?: (text: string) => void;
}

interface ModelReply {
	text: string;
	stopReason: AssistantMessage["stopReason"] | undefined;
	messages: AgentMessage[];
}

function isAssistant(message: AgentMessage): message is AssistantMessage {
	return message.role === "assistant";
}

function textOf(message: AssistantMessage | undefined): string {
	return (message?.content ?? []).map((part) => (part.type === "text" ? part.text : "")).join("");
}

function stopped(): Error {
	return new DOMException("aborted", "AbortError");
}

export async function askModel(request: ModelRequest): Promise<ModelReply> {
	const engine = request.engine ?? piEngineFor(request.role);
	const observer = request.chatId ? providerEventObserver(request.chatId, `ask:${request.role}`) : undefined;
	let turns = 0;
	const agent = new Agent({
		identity: APP_IDENTITY,
		sessionId: randomUUID(),
		initialState: {
			systemPrompt: request.systemPrompt,
			model: engine.model,
			thinkingLevel: engine.level,
			tools: request.tools ?? [],
			messages: request.messages ?? [],
		},
		streamFn: engine.streamFn,
		...(observer ? { onProviderStreamEvent: observer } : {}),
		finishTurn: () => (++turns >= request.maxTurns ? { action: "end" } : undefined),
	});

	agent.subscribe((event) => {
		if (event.type === "tool_execution_start") request.onToolStart?.(event.toolName, event.args);
		if (event.type === "message_update" && isAssistant(event.message)) request.onPartialText?.(textOf(event.message));
		if (event.type === "message_end" && isAssistant(event.message) && event.message.stopReason !== "aborted")
			request.onUsage?.(event.message.usage);
	});

	const stop = () => agent.abort();
	request.abortSignal?.addEventListener("abort", stop, { once: true });
	try {
		if (request.prompt === undefined) await agent.continue();
		else await agent.prompt({ role: "user", content: request.prompt, timestamp: Date.now() });
	} finally {
		request.abortSignal?.removeEventListener("abort", stop);
	}

	const messages = agent.state.messages
		.filter((message) => message.role !== "system")
		.slice(request.messages?.length ?? 0);
	const last = messages.findLast(isAssistant);
	if (request.abortSignal?.aborted || last?.stopReason === "aborted") throw stopped();
	if (last?.stopReason === "error") throw new Error(last.errorMessage ?? "the model call failed");
	return { text: textOf(last), stopReason: last?.stopReason, messages };
}
