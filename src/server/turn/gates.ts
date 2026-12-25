import { tutorInstructions } from "../../agent/instructions.ts";
import type { PiEngine } from "../../agent/models.ts";
import type { ChatRecord } from "../../core/contracts/chat.ts";
import { noKeyRefusal, noModelRefusal } from "../../core/refusals.ts";
import type { ModelChoice } from "../../core/settings.ts";
import { readSettings } from "../../store/settings.ts";
import { compactIfLong, longChatTokens, type CompactionPlan } from "../compaction.ts";
import { engineOf } from "../engines.ts";
import { providerKeyPresent } from "../keys.ts";
import { stores } from "../stores.ts";

const CHARACTERS_PER_TOKEN = 4;

interface OpenTurn {
	record: ChatRecord;
	engine: PiEngine;
}

type TurnGateOutcome = { outcome: "open"; turn: OpenTurn } | { outcome: "refused"; response: Response };

export function unknownChatResponse(): Response {
	return Response.json({ error: "Unknown chat" }, { status: 404 });
}

export function modelIdOf(engine: PiEngine): string {
	return `${engine.model.provider}:${engine.model.id}`;
}

function modelFor(chat: ChatRecord): ModelChoice | null {
	const strong = readSettings()?.models?.strong;
	const model = chat.settings?.model ?? strong?.model;
	return model ? { model, thinkingLevel: chat.settings?.thinkingLevel ?? strong?.thinkingLevel } : null;
}

function compactionPlan(engine: PiEngine): CompactionPlan {
	return {
		chatStore: stores.chatStore,
		engine,
		thresholdTokens: longChatTokens(engine.model.contextWindow),
		instructionTokens: Math.ceil(tutorInstructions().length / CHARACTERS_PER_TOKEN),
	};
}

function refused(chatId: string, body: object): TurnGateOutcome {
	console.info(`[chat ${chatId}] turn refused: ${JSON.stringify(body)}`);
	return { outcome: "refused", response: Response.json(body, { status: 503 }) };
}

export async function passTurnGates(chatId: string, chat: ChatRecord): Promise<TurnGateOutcome> {
	const choice = modelFor(chat);
	if (!choice) return refused(chatId, noModelRefusal());
	if (!providerKeyPresent(choice.model.provider)) return refused(chatId, noKeyRefusal(choice.model.provider));
	let engine: PiEngine;
	try {
		engine = engineOf(choice);
	} catch {
		return refused(chatId, { error: "The chosen model is no longer offered. Pick another in Settings → AI models." });
	}
	await compactIfLong(chatId, compactionPlan(engine));
	const record = stores.chatStore.getChat(chatId);
	return record
		? { outcome: "open", turn: { record, engine } }
		: { outcome: "refused", response: unknownChatResponse() };
}

export function compactAfterReply(chatId: string, engine: PiEngine): void {
	void compactIfLong(chatId, compactionPlan(engine));
}
