import { PROVIDER_KEYS } from "./key-catalog.ts";

const REFUSAL_CODES = ["no_model", "no_key"] as const;

export interface TurnRefusal {
	code: (typeof REFUSAL_CODES)[number];
	error: string;
}

export function noModelRefusal(): TurnRefusal {
	return { code: "no_model", error: "Choose a model for the tutor first, in Settings → AI models." };
}

export function noKeyRefusal(provider: string): TurnRefusal {
	const label = PROVIDER_KEYS.find((candidate) => candidate.id === provider)?.label ?? provider;
	return { code: "no_key", error: `There is no ${label} key yet. Add one in Settings → API keys.` };
}

export function setupRefusal(responseText: string | undefined): TurnRefusal | null {
	if (!responseText?.startsWith("{")) return null;
	try {
		const { code, error } = JSON.parse(responseText) as Partial<TurnRefusal>;
		return code && REFUSAL_CODES.includes(code) && typeof error === "string" ? { code, error } : null;
	} catch {
		return null;
	}
}
