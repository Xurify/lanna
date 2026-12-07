import type { Usage } from "@earendil-works/pi-ai";
import { findExplanationById, matchExplanations, type Explanation } from "../core/explanation-bank.ts";
import { parseRouterOutput, routerSystemPrompt, type ExplanationRoute } from "../core/explanation-router.ts";
import type { EffectiveSettings } from "../core/settings-resolution.ts";
import { explanationBank } from "./explanation-bank.ts";
import { piEngineForSpec, withThinkingLevel, type PiEngine } from "./models.ts";
import { runSubagent } from "./subagents/pi-run.ts";

export function routerEngineFor(
	settings: EffectiveSettings,
	fallbackEngine: PiEngine,
	hasProviderKey: (provider: string) => boolean,
): PiEngine {
	const cheapSlot = settings.models.cheap;
	if (cheapSlot && hasProviderKey(cheapSlot.provider)) {
		try {
			return piEngineForSpec({ ...cheapSlot, thinkingLevel: "off" });
		} catch {
			// Fall back to the active conversation engine when the cheap slot pin is absent from the catalog.
		}
	}
	return withThinkingLevel(fallbackEngine, "off");
}

function isAbortError(error: unknown): boolean {
	return (error instanceof Error && error.name === "AbortError") || (error as { name?: string })?.name === "AbortError";
}

export async function routeExplanationQuestion(options: {
	question: string;
	profile: string;
	engine: PiEngine;
	recentContext?: string;
	signal?: AbortSignal;
	onUsage?: (usage: Usage) => void;
}): Promise<{ route: ExplanationRoute; entry: Explanation | null }> {
	const bank = explanationBank(options.profile);
	if (bank.length === 0) return { route: { entryId: null, exact: false }, entry: null };
	const prompt = options.recentContext?.trim()
		? `Recent chat context:\n${options.recentContext.trim()}\n\nLatest learner message:\n${options.question}`
		: options.question;
	try {
		const subagentResult = await runSubagent([], {
			role: "researcher",
			engine: withThinkingLevel(options.engine, "off"),
			systemPrompt: routerSystemPrompt(bank, options.profile),
			prompt,
			maxTurns: 1,
			abortSignal: options.signal,
			onUsage: options.onUsage,
		});
		const validIds = new Set(bank.map((entry) => entry.id));
		const route = parseRouterOutput(subagentResult.text, validIds);
		const entry = route.entryId ? (findExplanationById(bank, route.entryId) ?? null) : null;
		return { route, entry };
	} catch (error) {
		if (isAbortError(error) && options.signal?.aborted) {
			console.warn("[explanation-router] timed out; falling back to keyword match");
		} else {
			console.warn("[explanation-router] failed; falling back to keyword match:", error);
		}
		const fallbackEntry = matchExplanations(bank, options.question, 1)[0] ?? null;
		return {
			route: { entryId: fallbackEntry?.id ?? null, exact: false },
			entry: fallbackEntry,
		};
	}
}
