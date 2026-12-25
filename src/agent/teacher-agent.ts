import { Agent, type AgentMessage, type AgentTool } from "@earendil-works/pi-agent-core";
import type { AssistantMessage, ToolResultMessage, Usage } from "@earendil-works/pi-ai";
import { closesChatReply, REPLY_FIRST, turnHasReplyText } from "../core/chat-answers.ts";
import { toLlmMessages } from "../core/model-context.ts";
import { tutorInstructions } from "./instructions.ts";
import { learnerProfileSegment } from "./learner-profile.ts";
import { APP_IDENTITY, type PiEngine } from "./models.ts";
import {
	askingForTheReply,
	ownReplyMarker,
	ownSlipOf,
	withLearnerNotes,
	type CheckReply,
	type NoteLearnerText,
} from "./own-reply.ts";
import { chatTools, type ChatToolContext } from "./tools/chat.ts";

export interface TutorOptions {
	engine: PiEngine;
	messages?: AgentMessage[];
	tools?: Record<string, AgentTool<any>>;
	chatId?: string;
	appContent?: string;
	noteLearnerText?: NoteLearnerText;
	checkReply?: CheckReply;
	onUsage?: (usage: Usage) => void;
}

function warnOfFailedRecords(message: AssistantMessage, results: ToolResultMessage[]): void {
	const failed = results.filter((result) => result.isError).map((result) => result.toolName);
	if (message.content.length > 0 && failed.length > 0)
		console.warn(`[chat] reply kept, record call failed and was not retried: ${failed.join(", ")}`);
}

export function createChatAgent(context: ChatToolContext, options: TutorOptions): Agent {
	const { engine, checkReply, noteLearnerText, onUsage } = options;
	const sentBack = new Set<string>();
	const slipIn = (messages: AgentMessage[]) => (checkReply ? ownSlipOf(messages, checkReply) : null);

	const agent = new Agent({
		identity: APP_IDENTITY,
		sessionId: options.chatId,
		initialState: {
			systemPrompt: [tutorInstructions(), options.appContent, learnerProfileSegment()]
				.filter(Boolean)
				.join("\n\n---\n\n"),
			model: engine.model,
			thinkingLevel: engine.level,
			tools: Object.values(options.tools ?? chatTools(context)),
			messages: options.messages ?? [],
		},
		streamFn: engine.streamFn,

		beforeToolCall: async ({ toolCall, assistantMessage, context: { messages } }) => {
			if (toolCall.name !== "pose" && toolCall.name !== "grade") return undefined;
			const turn = messages.at(-1) === assistantMessage ? messages : [...messages, assistantMessage];
			if (!turnHasReplyText(turn)) return { block: true, reason: REPLY_FIRST };
			const slip = slipIn(turn);
			if (!slip) return undefined;
			sentBack.add(toolCall.id);
			return { block: true, reason: slip };
		},

		finishTurn: ({ message, toolResults, context: { messages } }) => {
			const rewriting = toolResults.some((result) => sentBack.has(result.toolCallId));
			if (!rewriting && closesChatReply(message.content)) {
				warnOfFailedRecords(message, toolResults);
				return { action: "end" };
			}
			const slip = message.content.some((part) => part.type === "toolCall") ? null : slipIn(messages);
			if (slip) agent.followUp(ownReplyMarker(slip));
			return undefined;
		},

		convertToLlm: (messages) => {
			const transcript = toLlmMessages(messages);
			return askingForTheReply(noteLearnerText ? withLearnerNotes(transcript, noteLearnerText) : transcript);
		},
	});

	if (onUsage)
		agent.subscribe((event) => {
			if (event.type !== "message_end" || event.message.role !== "assistant") return;
			if (event.message.stopReason !== "aborted") onUsage(event.message.usage);
		});
	return agent;
}
