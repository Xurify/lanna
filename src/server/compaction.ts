import type { AgentMessage } from "@earendil-works/pi-agent-core";
import type { Usage } from "@earendil-works/pi-ai";
import { askModel } from "../agent/ask-model.ts";
import type { PiEngine } from "../agent/models.ts";
import {
	firstKeptIndex,
	measuredTokens,
	newCompactionMarker,
	REPLY_ROOM_TOKENS,
	roughTokens,
	summaryPrompt,
	whereToCut,
} from "../core/compaction.ts";
import type { LannaMessage } from "../core/chat-messages.ts";
import type { CallUsage } from "../core/contracts/chat.ts";
import { emit } from "../core/events.ts";
import { toLlmMessages } from "../core/model-context.ts";
import type { ChatStore } from "../core/ports.ts";
import { processWide } from "../core/process-wide.ts";
import { callUsageOf } from "./turn/usage.ts";

const DEFAULT_THRESHOLD_TOKENS = 150_000;

const NOTE_TAKER = "You take notes for a language tutor. Reply with the notes the request describes and nothing else.";

type Summarize = (prompt: string, engine: PiEngine) => Promise<{ summary: string; steps: CallUsage[] }>;

export interface CompactionPlan {
	chatStore: ChatStore;
	engine: PiEngine;
	thresholdTokens: number;
	instructionTokens: number;
	summarize?: Summarize;
}

const running = processWide("chat.compactions", () => new Map<string, Promise<void>>());

export function compactionInFlight(chatId: string): boolean {
	return running.has(chatId);
}

export function thresholdTokensFor(setting: number | undefined, contextWindow: number | undefined): number {
	const wanted = setting ?? DEFAULT_THRESHOLD_TOKENS;
	return contextWindow === undefined ? wanted : Math.min(wanted, Math.max(1, contextWindow - REPLY_ROOM_TOKENS));
}

export function nextRequestTokens(messages: readonly LannaMessage[], instructionTokens: number): number {
	const measured = measuredTokens(messages);
	if (measured !== null) return measured;
	const sent = toLlmMessages(messages as readonly AgentMessage[]);
	return sent.reduce((sum, message) => sum + roughTokens(message), instructionTokens);
}

export async function compactIfLong(chatId: string, plan: CompactionPlan): Promise<void> {
	while (running.has(chatId)) await running.get(chatId);
	const messages = plan.chatStore.getChat(chatId)?.messages ?? [];
	const tokensBefore = nextRequestTokens(messages, plan.instructionTokens);
	if (tokensBefore <= plan.thresholdTokens) return;
	const cut = whereToCut(messages);
	if (cut <= firstKeptIndex(messages)) return;
	const work = summarizeStart(chatId, plan, messages, cut, tokensBefore)
		.catch((error: unknown) => console.error(`[chat ${chatId}] could not summarize the start of the chat:`, error))
		.finally(() => {
			running.delete(chatId);
			emit("compaction-changed", { chatId, running: false });
		});
	running.set(chatId, work);
	emit("compaction-changed", { chatId, running: true });
	await work;
}

async function summarizeStart(
	chatId: string,
	plan: CompactionPlan,
	messages: readonly LannaMessage[],
	cut: number,
	tokensBefore: number,
): Promise<void> {
	const { summary, steps } = await (plan.summarize ?? askForSummary)(summaryPrompt(messages, cut), plan.engine);
	const current = plan.chatStore.getChat(chatId);
	if (!current || summary.trim() === "") return;
	const model = `${plan.engine.model.provider}:${plan.engine.model.id}`;
	const at = new Date().toISOString();
	const marker = newCompactionMarker(summary, { firstKeptMessageId: messages[cut]!.id, tokensBefore, model, at });
	plan.chatStore.saveMessages(chatId, [...current.messages, marker]);
	plan.chatStore.appendTurnUsage(chatId, { id: crypto.randomUUID(), messageId: marker.id, at, model, steps });
	emit("record-changed", { chatId });
}

const askForSummary: Summarize = async (prompt, engine) => {
	const steps: CallUsage[] = [];
	const { text } = await askModel({
		role: "teacher",
		engine,
		systemPrompt: NOTE_TAKER,
		prompt,
		maxTurns: 1,
		onUsage: (usage: Usage) => steps.push(callUsageOf(usage)),
	});
	return { summary: text, steps };
};
