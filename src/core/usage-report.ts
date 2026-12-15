import type { VoiceSpend } from "./voice-usage.ts";

export type SessionMode = "learn" | "chat" | "talk" | "story" | "why" | "practice";

export interface SessionSpend {
	id: string;
	title: string;
	mode: SessionMode;
	deleted: boolean;
	createdAt: string;
	updatedAt: string;
	turns: number;
	inputTokens: number;
	outputTokens: number;
	cacheReadTokens: number;
	cacheWriteTokens: number;
	costUsd: number | null;
	unpricedTurns: number;
	jobsUsd: number;
	models: string[];
}

export interface UsageReport {
	generatedAt: string;
	totalUsd: number;
	turnsUsd: number;
	jobsUsd: number;
	storiesUsd: number;
	stories: { count: number; unpriced: number };
	speakUsd: number;
	speak: { count: number; unpriced: number };
	videosUsd: number;
	videos: { count: number; unpriced: number };
	placementUsd?: number;
	placement?: { count: number; unpriced: number };
	wordChecksUsd?: number;
	wordChecks?: { count: number; unpriced: number };
	writingUsd?: number;
	writing?: { count: number; unpriced: number };
	languagesUsd?: number;
	languages?: { count: number; unpriced: number };
	voiceUsd?: number;
	voice?: VoiceSpend;
	unpricedTurns: number;
	byMonth: Array<{ month: string; usd: number; turns: number }>;
	byMode: Array<{ mode: SessionMode; sessions: number; turns: number; usd: number }>;
	sessions: SessionSpend[];
	audio: { clips: number; bytes: number; byTier: Record<string, number>; elevenLabsCharacters: number };
	tokens: { input: number; output: number; cacheRead: number; cacheWrite: number };
}
