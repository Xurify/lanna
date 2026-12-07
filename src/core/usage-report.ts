/**
 * The spending report's shape (Settings → Spending, GET /api/usage) —
 * pure types, shared by the server fold (src/server/usage-report.ts) and
 * the browser section (components/settings/usage-section.tsx).
 */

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
	/** Model turns in USD; null when every turn was unpriced. */
	costUsd: number | null;
	unpricedTurns: number;
	/** Sub-agent jobs (research, visuals) started from this chat, USD. */
	jobsUsd: number;
	models: string[];
}

export interface UsageReport {
	generatedAt: string;
	/** Everything priced, USD: turns + jobs + stories + spoken scenes. */
	totalUsd: number;
	turnsUsd: number;
	jobsUsd: number;
	/** Story episodes written for the Read task (src/server/reading.ts), USD. */
	storiesUsd: number;
	/** Episodes written, and how many had no catalog price. */
	stories: { count: number; unpriced: number };
	/** Spoken scenes (the Speak task, src/server/speak.ts), USD. */
	speakUsd: number;
	speak: { count: number; unpriced: number };
	/** Videos prepared for the Watch task (src/server/watch.ts): translation + questions, USD. */
	videosUsd: number;
	videos: { count: number; unpriced: number };
	/** Placement checks (src/server/placement.ts): judged answers + the Socratic stage, USD. */
	placementUsd?: number;
	placement?: { count: number; unpriced: number };
	/** Word checks (src/server/word-estimate.ts): typed meanings the dictionary words differently, marked by a model, USD. */
	wordChecksUsd?: number;
	wordChecks?: { count: number; unpriced: number };
	writingUsd?: number;
	writing?: { count: number; unpriced: number };
	/** Courses and story bibles written while adding a language (src/server/language-add.ts), USD. */
	languagesUsd?: number;
	languages?: { count: number; unpriced: number };
	/** Paid voice calls (Live talk, speech-to-text, spoken clips, dictation), priced from the dated rate table, USD. */
	voiceUsd?: number;
	voice?: VoiceSpend;
	unpricedTurns: number;
	/** YYYY-MM → USD (turns and jobs by their own dates). */
	byMonth: Array<{ month: string; usd: number; turns: number }>;
	byMode: Array<{ mode: SessionMode; sessions: number; turns: number; usd: number }>;
	sessions: SessionSpend[];
	audio: { clips: number; bytes: number; byTier: Record<string, number>; elevenLabsCharacters: number };
	tokens: { input: number; output: number; cacheRead: number; cacheWrite: number };
}
