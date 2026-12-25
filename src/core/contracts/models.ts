import type { ThinkingLevel } from "@earendil-works/pi-agent-core";
import type { ModelsSettings, SearchEngineId } from "../settings.ts";

export interface ModelCatalogEntry {
	id: string;
	name: string;
	provider: string;
	input: ("text" | "image")[];
	supportedLevels: ThinkingLevel[];
	// US dollars per million tokens, as pi-ai lists them.
	cost: { input: number; output: number; cacheRead: number; cacheWrite: number };
	contextWindow: number;
}

export interface CatalogProvider {
	id: string;
	envVar: string;
	keyPresent: boolean;
}

export interface ModelCatalogResponse {
	models: ModelCatalogEntry[];
	slots: ModelsSettings;
	providers: CatalogProvider[];
	sttEngines: ("elevenlabs" | "deepgram" | "groq")[];
	searchEngines: SearchEngineId[];
	elevenLabsReady: boolean;
}
