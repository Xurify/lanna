import type { AiStatus } from "../core/ai-status.ts";
import type { ModelChoice } from "../core/settings.ts";
import { readSettings } from "../store/settings.ts";
import { providerKeyPresent } from "./keys.ts";

type PreferredSlot = "cheap" | "strong";

export function aiSlot(prefer: PreferredSlot = "cheap"): ModelChoice | null {
	const { strong, cheap } = readSettings()?.models ?? {};
	return (prefer === "strong" ? (strong ?? cheap) : (cheap ?? strong)) ?? null;
}

export function aiStatus(prefer: PreferredSlot = "cheap"): AiStatus {
	const choice = aiSlot(prefer);
	if (!choice) return { ready: false, reason: "no-model" };
	const { provider, id } = choice.model;
	return providerKeyPresent(provider)
		? { ready: true, model: `${provider}:${id}` }
		: { ready: false, reason: "no-key", provider };
}

function missingKey(provider: string | undefined): string {
	return `The ${provider} key is missing. Add it in Settings → API keys, or pick another model in Settings → AI models.`;
}

export function aiMissing(status: AiStatus): string {
	if (status.ready) return "";
	return status.reason === "no-key"
		? missingKey(status.provider)
		: "No model is set. Pick one in Settings → AI models, and add its key in Settings → API keys.";
}

export function friendlyAiError(error: unknown): string {
	const message = error instanceof Error ? error.message : String(error);
	const provider = /Provider is not configured: (\S+)/.exec(message)?.[1];
	if (provider) return missingKey(provider);
	if (/\b(401|403)\b|invalid.*(api )?key|unauthori[sz]ed/i.test(message))
		return "The model refused the key. Check it in Settings → API keys.";
	return message;
}
