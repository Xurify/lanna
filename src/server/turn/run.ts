import type { AgentMessage } from "@earendil-works/pi-agent-core";
import { activeProfile } from "../../../config.ts";
import { resolveExplainTurn, type ExplainTurnDecision } from "../../agent/explain-turn.ts";
import { withThinkingLevel, type PiEngine } from "../../agent/models.ts";
import { learnerExplanationLanguages } from "../../agent/learner-profile.ts";
import { splitAttachedPdfs } from "../../core/attached-pdf.ts";
import { questionOpen } from "../../core/chat-answers.ts";
import { userFacingTextOf, type LannaMessage } from "../../core/chat-messages.ts";
import { messagesFor, type ChatInput } from "../../core/input-events.ts";
import { projectView } from "../../core/view.ts";
import { aiStatus } from "../ai-status.ts";
import { slotEngine } from "../engines.ts";
import { chatStore } from "../../store/chats.ts";
import { buildTurnAgent, type AgentFactory } from "./agent.ts";
import { collectToolCallIds } from "./call-ids.ts";
import { compactAfterReply, modelIdOf, passTurnGates, unknownChatResponse } from "./gates.ts";
import { describeModelError } from "../model-error.ts";
import { beginTurn, endTurn, registerTurn, rememberTurnFailure } from "./registry.ts";
import { persistTurn, TurnPersistenceError } from "./persist.ts";
import { runPiTurn } from "./stream.ts";
import { createTurnUsage, type TurnUsageLedger } from "./usage.ts";

interface SettlingTurn {
	chatId: string;
	baseCount: number;
	usage: TurnUsageLedger;
	engine: PiEngine;
}

function settlementErrorText(error: unknown): string {
	return error instanceof TurnPersistenceError ? error.message : "An error occurred.";
}

function updateFlushOverride(): { updateFlushMs?: number } {
	return process.env.LANNA_UPDATE_FLUSH_MS ? { updateFlushMs: Number(process.env.LANNA_UPDATE_FLUSH_MS) } : {};
}

const ROUTER_TIMEOUT_MS = 6000;

function routerEngineFor(tutor: PiEngine): PiEngine {
	const cheap = aiStatus("cheap").ready ? slotEngine("cheap", "off") : null;
	return withThinkingLevel(cheap?.engine ?? tutor, "off");
}

function recentContextFor(messages: readonly LannaMessage[]): string {
	return messages
		.filter((message) => message.role === "user" || message.role === "assistant")
		.slice(-2)
		.flatMap((message) => {
			const text = userFacingTextOf(message.content).join("\n").trim();
			return text ? [`${message.role}: ${text.slice(0, 200)}`] : [];
		})
		.join("\n");
}

function recordFirstAssistantUsage(
	chatId: string,
	stamped: LannaMessage[],
	usage: TurnUsageLedger,
	modelId: string,
): void {
	const response = stamped.find((message) => message.role === "assistant");
	if (!response || usage.steps.length === 0) return;
	chatStore.addTurn(chatId, {
		id: usage.id,
		messageId: response.id,
		at: new Date().toISOString(),
		model: modelId,
		steps: usage.steps,
	});
}

function settleTurn(turn: SettlingTurn, finalMessages: AgentMessage[], isAborted: boolean): void {
	const stamped = persistTurn(chatStore, turn.chatId, turn.baseCount, finalMessages, isAborted);
	recordFirstAssistantUsage(turn.chatId, stamped, turn.usage, modelIdOf(turn.engine));
	endTurn(turn.chatId);
	if (process.env.NODE_ENV !== "test") compactAfterReply(turn.chatId, turn.engine);
}

function failSettlement(chatId: string, error: unknown, reportedErrorText: string | undefined): void {
	rememberTurnFailure(chatId, reportedErrorText ?? settlementErrorText(error));
	endTurn(chatId);
}

export async function runTurn(chatId: string, input: ChatInput, buildAgent?: AgentFactory): Promise<Response> {
	const record = chatStore.get(chatId);
	if (!record) return unknownChatResponse();
	const gates = await passTurnGates(chatId, record);
	if (gates.outcome === "refused") return gates.response;
	const { turn } = gates;

	if (!beginTurn(chatId)) {
		console.info(`[chat ${chatId}] turn already in flight — request rejected`);
		return Response.json({ error: "A turn is already running for this session" }, { status: 409 });
	}

	const merged = [...turn.record.messages, ...messagesFor(input)];
	try {
		chatStore.saveMessages(chatId, merged);
	} catch (err) {
		console.error(`[chat ${chatId}] write-ahead persist failed:`, err);
		endTurn(chatId);
		return new Response("Your input could not be saved. Please try again.", { status: 500 });
	}

	const usage = createTurnUsage();
	const settling = { chatId, baseCount: merged.length, usage, engine: turn.engine };
	try {
		const latestUserText = input.type === "text" ? input.text : undefined;
		let explainDecision: ExplainTurnDecision | undefined;
		if (!buildAgent && latestUserText) {
			const draft = splitAttachedPdfs(latestUserText);
			const hasAttachment = draft.pdfs.length > 0 || draft.images.length > 0;
			const openQuestion = questionOpen(projectView(turn.record.messages));
			const priorAssistantTexts = turn.record.messages
				.filter((message) => message.role === "assistant")
				.flatMap((message) => userFacingTextOf(message.content));
			explainDecision = await resolveExplainTurn({
				profile: activeProfile(),
				question: latestUserText,
				routerEngine: routerEngineFor(turn.engine),
				explanationLanguages: learnerExplanationLanguages(),
				priorAssistantTexts,
				recentContext: recentContextFor(turn.record.messages),
				openQuestion,
				hasAttachment,
				signal: AbortSignal.timeout(ROUTER_TIMEOUT_MS),
				onUsage: usage.collect,
			});
		}
		const agent = buildTurnAgent(
			{
				chatId,
				kind: turn.record.kind,
				engine: turn.engine,
				messages: merged,
				usage,
				explainDecision,
				explainQuestionText: latestUserText,
			},
			buildAgent,
		);
		const handle = runPiTurn({
			agent,
			...updateFlushOverride(),
			usedToolCallIds: new Set(collectToolCallIds(merged)),
			onError: (error) => {
				console.error(`[chat ${chatId}] turn error:`, error);
				return "An error occurred.";
			},
			describeFailure: ({ errorMessage, provider, model }) =>
				describeModelError(errorMessage ?? "", `${provider}:${model}`),
			onSettleError: settlementErrorText,
			onSettleFailure: (error, reportedErrorText) => failSettlement(chatId, error, reportedErrorText),
			onFinish: (finalMessages, isAborted) => settleTurn(settling, finalMessages, isAborted),
		});
		// pi-agent-core starts the loop on a later microtask, so the turn is registered before it can settle.
		registerTurn(chatId, handle);
		// Browsers allow six HTTP/1.1 connections per origin, so the POST acknowledges and closes; a view attaches through the stream route.
		return Response.json({ ok: true });
	} catch (err) {
		endTurn(chatId);
		console.error(`[chat ${chatId}] turn failed to start:`, err);
		return Response.json({ error: "Failed to start the turn" }, { status: 500 });
	}
}
