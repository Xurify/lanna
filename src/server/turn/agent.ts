import fs from "node:fs";
import path from "node:path";
import { createChatAgent, type AgentBuildOptions, type TeachingAgent } from "../../agent/teacher-agent.ts";
import { capThinkingLevel, piEngineForSpec, type PiEngine } from "../../agent/models.ts";
import type { SourceToolContext } from "../../agent/tools/sources.ts";
import { engineForExplainDecision, type ExplainTurnDecision } from "../../agent/explain-turn.ts";
import { explanationContextFor } from "../../agent/explanation-bank.ts";
import { slovakLookup } from "../../agent/lexicon.ts";
import { activeProfile, PATHS, type ModelRole } from "../../../config.ts";
import { asAgentMessages, type LannaMessage } from "../../core/chat-messages.ts";
import type { ChatRecord } from "../../core/contracts/chat.ts";
import { checkNote, checkText, ownReplyNoteFor } from "../../core/language-check.ts";
import { resolveRoleSpec, type EffectiveSettings } from "../../core/settings-resolution.ts";
import { voiceTurnPrompt, type VoiceTurnContext } from "../../core/voice-reply.ts";
import { appContentNow } from "../app-content.ts";
import { recordChatAnswer } from "../chat-evidence.ts";
import { drawForReply, latestReplyText } from "../drawing.ts";
import { providerKeyPresent } from "../keys.ts";
import { enqueueWords, reviewDigest } from "../review.ts";
import { searchProvider } from "../search.ts";
import { stores } from "../stores.ts";
import { callUsageOf, type TurnUsageLedger } from "./usage.ts";

export type AgentFactory = (opts: AgentBuildOptions & { kind?: ChatRecord["kind"] }) => TeachingAgent;

interface TurnAgentPlan {
	chatId: string;
	kind: ChatRecord["kind"];
	engine: PiEngine;
	messages: LannaMessage[];
	usage: TurnUsageLedger;
	settings: EffectiveSettings;
	explainDecision?: ExplainTurnDecision;
	explainQuestionText?: string;
	voiceContext?: VoiceTurnContext;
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
	if (!stores.chatStore.getChat(chatId)?.tutorUnit) return undefined;
	try {
		return fs.readFileSync(TUTOR_UNIT_FRAGMENT, "utf-8").trim();
	} catch {
		return undefined;
	}
}

export function withSlovakEvidence(message: LannaMessage): LannaMessage {
	if (message.role !== "custom" || message.customType !== "practice-thinking") return message;
	const text = (message.details as { text?: string } | undefined)?.text;
	const note = text ? checkerNoteFor(activeProfile(), text) : null;
	return note ? { ...message, content: `${message.content}\n\n${note}` } : message;
}

function resolveEngine(role: ModelRole): PiEngine | undefined {
	const spec = resolveRoleSpec(role, stores.settingsStore.readSettings());
	return spec ? piEngineForSpec(spec) : undefined;
}

function sourcesFor(chatId: string, usage: TurnUsageLedger): SourceToolContext {
	return {
		chatId,
		engineFor: (reader) => resolveEngine(reader === "research" ? "researcher" : "pdfReader"),
		cannotRun: (readerEngine) =>
			providerKeyPresent(readerEngine.model.provider) ? null : "its model's provider has no key (Settings → API keys)",
		search: searchProvider,
		recordUsage: (model, steps) =>
			stores.chatStore.appendTurnUsage(chatId, {
				id: crypto.randomUUID(),
				messageId: `reader_${usage.id}`,
				at: new Date().toISOString(),
				model,
				steps: steps.map(callUsageOf),
			}),
	};
}

const VOICE_THINKING = "low";

function agentOptionsOf(plan: TurnAgentPlan): AgentBuildOptions {
	const engine = plan.voiceContext
		? capThinkingLevel(plan.engine, VOICE_THINKING)
		: plan.explainDecision
			? engineForExplainDecision(plan.engine, plan.explainDecision)
			: plan.engine;
	return {
		engine,
		messages: asAgentMessages(plan.messages),
		onUsage: plan.usage.collect,
		toolToggles: plan.settings.agent.tools,
		chatId: plan.chatId,
		promptSwitches: plan.settings.agent.prompts,
	};
}

function chatAgentOf(plan: TurnAgentPlan, options: AgentBuildOptions): TeachingAgent {
	const conversation = Boolean(plan.voiceContext);
	const agent: TeachingAgent = createChatAgent(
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
						chatId: plan.chatId,
					}),
			},
			sources: sourcesFor(plan.chatId, plan.usage),
		},
		{
			...options,
			conversation,
			noteLearnerText: (text) => chatCheckerNote(text, plan),
			checkReply: plan.explainDecision?.kind === "verbatim" ? undefined : replyCheckerNote,
			appContent: plan.voiceContext
				? voiceTurnPrompt(plan.voiceContext)
				: [chatAppContent(plan.chatId), tutorUnitFragment(plan.chatId)].filter(Boolean).join("\n\n---\n\n"),
		},
	);
	return agent;
}

export function buildTurnAgent(plan: TurnAgentPlan, buildAgent?: AgentFactory): TeachingAgent {
	const options = agentOptionsOf(plan);
	if (buildAgent) return buildAgent({ ...options, kind: plan.kind });
	return chatAgentOf(plan, options);
}
