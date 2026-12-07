import type { ThinkingLevel } from "@earendil-works/pi-agent-core";
import type { Usage } from "@earendil-works/pi-ai";
import { isExplanationQuestion } from "../core/explain-question.ts";
import { explanationNoteForEntries, type Explanation } from "../core/explanation-bank.ts";
import { canDeliverVerbatim } from "../core/explanation-router.ts";
import { explanationBank, referencePassagesFor } from "./explanation-bank.ts";
import { routeExplanationQuestion } from "./explanation-router.ts";
import { upgradeThinkingLevel, verbatimEngine, type PiEngine } from "./models.ts";

export type ExplainTurnDecision =
	| { kind: "verbatim"; entry: Explanation; replyText: string }
	| {
			kind: "guided";
			note: string | null;
			unmatched: boolean;
			entry: Explanation | null;
			referencePassages: string | null;
	  }
	| { kind: "normal" };

export const UNMATCHED_EXPLAIN_THINKING: ThinkingLevel = "xhigh";

export async function resolveExplainTurn(options: {
	profile: string;
	question: string;
	routerEngine: PiEngine;
	explanationLanguages?: readonly string[];
	priorAssistantTexts?: readonly string[];
	recentContext?: string;
	openQuestion?: boolean;
	hasAttachment?: boolean;
	signal?: AbortSignal;
	onUsage?: (usage: Usage) => void;
}): Promise<ExplainTurnDecision> {
	if (
		options.openQuestion ||
		options.hasAttachment ||
		!isExplanationQuestion(options.question) ||
		explanationBank(options.profile).length === 0
	) {
		return { kind: "normal" };
	}
	const { route, entry } = await routeExplanationQuestion({
		question: options.question,
		profile: options.profile,
		engine: options.routerEngine,
		recentContext: options.recentContext,
		signal: options.signal,
		onUsage: options.onUsage,
	});
	if (
		canDeliverVerbatim({
			route,
			entry,
			explanationLanguages: options.explanationLanguages ?? ["en"],
			priorAssistantTexts: options.priorAssistantTexts ?? [],
			openQuestion: Boolean(options.openQuestion),
			hasAttachment: Boolean(options.hasAttachment),
		})
	) {
		return { kind: "verbatim", entry: entry!, replyText: entry!.body };
	}
	const referencePassages = referencePassagesFor(options.question, options.profile);
	const bankNote = entry
		? explanationNoteForEntries([entry], { partial: !route.exact, profile: options.profile })
		: null;
	const note = [bankNote, referencePassages].filter(Boolean).join("\n\n") || null;
	return {
		kind: "guided",
		note,
		unmatched: entry === null || !route.exact,
		entry,
		referencePassages,
	};
}

export function engineForExplainDecision(baseEngine: PiEngine, decision: ExplainTurnDecision): PiEngine {
	if (decision.kind === "verbatim") return verbatimEngine(decision.replyText, baseEngine.model);
	if (decision.kind === "guided" && decision.unmatched) {
		return upgradeThinkingLevel(baseEngine, UNMATCHED_EXPLAIN_THINKING);
	}
	return baseEngine;
}
