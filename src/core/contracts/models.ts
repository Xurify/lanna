import type { ThinkingLevel } from "@earendil-works/pi-agent-core";
import type { BackgroundModelRole, ModelSlotName } from "../settings.ts";

// pi-ai's catalog gives costs in USD per 1M tokens.
export interface ModelCatalogEntry {
	id: string;
	name: string;
	provider: string;
	reasoning: boolean;
	input: ("text" | "image")[];
	supportedLevels: ThinkingLevel[];
	cost: { input: number; output: number; cacheRead: number; cacheWrite: number };
	contextWindow: number;
	maxTokens: number;
}

export interface CatalogDefaults {
	model: { provider: string; id: string };
	thinkingLevel?: ThinkingLevel;
}

export type RolePins = Record<
	BackgroundModelRole,
	{ model: { provider: string; id: string }; thinkingLevel?: ThinkingLevel } | null
>;

export type SlotPins = Record<
	ModelSlotName,
	{ model: { provider: string; id: string }; thinkingLevel?: ThinkingLevel } | null
>;

export interface ModelCatalogResponse {
	models: ModelCatalogEntry[];
	defaults: CatalogDefaults | null;
	rolePins: RolePins;
	slots: SlotPins;
	providers: CatalogProvider[];
	dictationReady?: boolean;
	sttEngines?: ("elevenlabs" | "deepgram" | "groq")[];
	elevenLabsReady?: boolean;
}

export interface CatalogProvider {
	id: string;
	envVar: string;
	keyPresent: boolean;
}
