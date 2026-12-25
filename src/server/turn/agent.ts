import fs from "node:fs";
import path from "node:path";
import type { Agent } from "@earendil-works/pi-agent-core";
import { createChatAgent, type TutorOptions } from "../../agent/teacher-agent.ts";
import type { PiEngine } from "../../agent/models.ts";
import type { SourceToolContext } from "../../agent/tools/sources.ts";
import { engineForExplainDecision, type ExplainTurnDecision } from "../../agent/explain-turn.ts";
import { explanationContextFor } from "../../agent/explanation-bank.ts";
import { slovakLookup } from "../../agent/lexicon.ts";
import { activeProfile, PATHS } from "../../../config.ts";
import { asAgentMessages, type LannaMessage } from "../../core/chat-messages.ts";
import type { ChatRecord } from "../../core/contracts/chat.ts";
import { checkNote, checkText, ownReplyNoteFor } from "../../core/language-check.ts";
import { appContentNow } from "../app-content.ts";
import { recordChatAnswer } from "../chat-evidence.ts";
import { drawForReply, latestReplyText } from "../drawing.ts";
import { pictureEngine, slotEngine } from "../engines.ts";
import { providerKeyPresent } from "../keys.ts";
import { enqueueWords, reviewDigest } from "../review.ts";
import { webSearch } from "../search.ts";
import { chatStore } from "../../store/chats.ts";
import { readSettings } from "../../store/settings.ts";
import { callUsageOf, type TurnUsageLedger } from "./usage.ts";

export type AgentFactory = (opts: TutorOptions & { kind?: ChatRecord["kind"] }) => Agent;

interface TurnAgentPlan {
	chatId: string;
	kind: ChatRecord["kind"];
	engine: PiEngine;
	messages: LannaMessage[];
	usage: TurnUsageLedger;
	explainDecision?: ExplainTurnDecision;
	explainQuestionText?: string;
}

const reviewSeam = {
	enqueue: (slugs: string[]) => enqueueWords(slugs),
	digest: () => reviewDigest(),
};

function lookupFor(profile: string) {
	return profile === "slovak" ? (slovakLookup(profile) ?? undefined) : undefined;
}

function checkerNoteFor(profile: string, text: string): string | null {
	const check = checkText(profile, text, lookupFor(profile));
	return check ? checkNote(check) : null;
}

function chatCheckerNote(text: string, plan?: TurnAgentPlan): string | null {
	if (text.startsWith("[")) return null;
	const checker = checkerNoteFor(activeProfile(), text);
	const explanation =
		plan?.explainDecision?.kind === "guided" && text === plan.explainQuestionText
			? plan.explainDecision.note
			: explanationContextFor(text);
	return [checker, explanation].filter(Boolean).join("\n\n") || null;
}

function replyCheckerNote(reply: string, learnerText: string): string | null {
	const profile = activeProfile();
	return ownReplyNoteFor(profile, reply, learnerText, lookupFor(profile));
}

function chatAppContent(chatId: string): string | undefined {
	try {
		return appContentNow();
	} catch (err) {
		console.error(`[chat ${chatId}] the app's content map could not be read:`, err);
		return "# What the app has\n\nNot available this turn: say you cannot look up the app's lessons right now.";
	}
}

const TUTOR_UNIT_FRAGMENT = path.join(PATHS.root, "src", "agent", "prompts", "chat", "tutor-unit.md");

function tutorUnitFragment(chatId: string): string | undefined {
	if (!chatStore.get(chatId)?.tutorUnit) return undefined;
	try {
		return fs.readFileSync(TUTOR_UNIT_FRAGMENT, "utf-8").trim();
	} catch {
		return undefined;
	}
}

function sourcesFor(chatId: string, usage: TurnUsageLedger): SourceToolContext {
	const tools = readSettings()?.tools;
	return {
		engineFor: (reader) => (reader === "research" ? (slotEngine("cheap")?.engine ?? null) : pictureEngine()),
		cannotRun: (readerEngine) =>
			providerKeyPresent(readerEngine.model.provider) ? null : "its model's provider has no key (Settings → API keys)",
		webSearch,
		enabled: { research: tools?.research !== false, pdf: tools?.pdf !== false },
		recordUsage: (model, steps) =>
			chatStore.addTurn(chatId, {
				id: crypto.randomUUID(),
				messageId: `reader_${usage.id}`,
				at: new Date().toISOString(),
				model,
				steps: steps.map(callUsageOf),
			}),
	};
}

function agentOptionsOf(plan: TurnAgentPlan): TutorOptions {
	const engine = plan.explainDecision ? engineForExplainDecision(plan.engine, plan.explainDecision) : plan.engine;
	return {
		engine,
		messages: asAgentMessages(plan.messages),
		onUsage: plan.usage.collect,
		chatId: plan.chatId,
	};
}

function chatAgentOf(plan: TurnAgentPlan, options: TutorOptions): Agent {
	const agent: Agent = createChatAgent(
		{
			review: reviewSeam,
			answers: {
				record: (answer) => recordChatAnswer({ ...answer, at: new Date().toISOString(), chatId: plan.chatId }),
			},
			drawing: {
				draw: (brief, signal) =>
					drawForReply({
						engine: plan.engine,
						reply: latestReplyText(agent.state.messages),
						brief,
						signal,
						onUsage: plan.usage.collect,
					}),
			},
			sources: sourcesFor(plan.chatId, plan.usage),
		},
		{
			...options,
			noteLearnerText: (text) => chatCheckerNote(text, plan),
			checkReply: plan.explainDecision?.kind === "verbatim" ? undefined : replyCheckerNote,
			appContent: [chatAppContent(plan.chatId), tutorUnitFragment(plan.chatId)].filter(Boolean).join("\n\n---\n\n"),
		},
	);
	return agent;
}

export function buildTurnAgent(plan: TurnAgentPlan, buildAgent?: AgentFactory): Agent {
	const options = agentOptionsOf(plan);
	if (buildAgent) return buildAgent({ ...options, kind: plan.kind });
	return chatAgentOf(plan, options);
}
