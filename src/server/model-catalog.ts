import { getSupportedThinkingLevels, type Api, type Model } from "@earendil-works/pi-ai";
import { piModels } from "../agent/models.ts";
import { isSubscriptionProvider } from "../agent/subscriptions.ts";
import type { CatalogProvider, ModelCatalogEntry, ModelCatalogResponse } from "../core/contracts/models.ts";
import { SUBSCRIPTIONS } from "../core/contracts/subscriptions.ts";
import { PROVIDER_KEYS } from "../core/key-catalog.ts";
import { readSettings } from "../store/settings.ts";
import { subscriptionCredential } from "../store/subscription-credentials.ts";
import { keyValue, providerKeyPresent } from "./keys.ts";
import { availableSearchEngines } from "./search.ts";
import { availableSttEngines } from "./stt-engine.ts";

function modelsOf(provider: string): readonly Model<Api>[] {
	const all = piModels().getModels(provider);
	if (!isSubscriptionProvider(provider)) return all;
	return piModels().getProvider(provider)?.filterModels?.(all, subscriptionCredential(provider)) ?? all;
}

function entryOf(model: Model<Api>): ModelCatalogEntry {
	const { id, name, provider, input, cost, contextWindow } = model;
	return { id, name, provider, input, cost, contextWindow, supportedLevels: getSupportedThinkingLevels(model) };
}

function providers(): CatalogProvider[] {
	const withKeys = PROVIDER_KEYS.map(({ id, envVar }) => ({ id, envVar }));
	const withSignIn = SUBSCRIPTIONS.map(({ id }) => ({ id, envVar: "" }));
	return [...withKeys, ...withSignIn]
		.map((provider) => ({ ...provider, keyPresent: providerKeyPresent(provider.id) }))
		.toSorted((left, right) => left.id.localeCompare(right.id));
}

export function modelCatalog(): ModelCatalogResponse {
	const all = providers();
	return {
		models: all
			.filter((provider) => provider.keyPresent)
			.flatMap((provider) =>
				modelsOf(provider.id)
					.map(entryOf)
					.toSorted((left, right) => left.id.localeCompare(right.id)),
			),
		slots: readSettings()?.models ?? {},
		providers: all,
		sttEngines: availableSttEngines(),
		searchEngines: availableSearchEngines(),
		elevenLabsReady: keyValue("ELEVENLABS_API_KEY") !== undefined,
	};
}
