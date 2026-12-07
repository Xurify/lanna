import type { CredentialStore } from "@earendil-works/pi-ai";
import { processWide } from "../core/process-wide.ts";

type ModelNameLookup = (provider: string, id: string) => string | undefined;

interface AgentRuntimeHooks {
	credentials?: CredentialStore;
	onCredentialsChange?: () => void;
	lookupModelName?: ModelNameLookup;
}

const hooks = processWide<AgentRuntimeHooks>("agent.runtimeHooks", () => ({}));

export function setSubscriptionCredentials(store: CredentialStore): void {
	hooks.credentials = store;
	hooks.onCredentialsChange?.();
}

export function getSubscriptionCredentials(): CredentialStore | undefined {
	return hooks.credentials;
}

export function onSubscriptionCredentialsChange(listener: () => void): void {
	hooks.onCredentialsChange = listener;
}

export function setModelNameLookup(lookup: ModelNameLookup): void {
	hooks.lookupModelName = lookup;
}

export function lookupModelName(provider: string, id: string): string | undefined {
	return hooks.lookupModelName?.(provider, id);
}
