import type { ThinkingLevel } from "@earendil-works/pi-agent-core";
import type { LannaMessage } from "../chat-messages.ts";

export type ChatKind = "practice" | "chat";

export interface ChatRecord {
	id: string;
	title: string;
	createdAt: string;
	updatedAt: string;
	messages: LannaMessage[];
	kind?: ChatKind;
	turns?: TurnUsage[];
	settings?: ChatSettings;
	tutorUnit?: string;
	tutorCounted?: boolean;
	archivedAt?: string;
	ephemeral?: boolean;
	version?: number;
}

export const CURRENT_CHAT_VERSION = 1;

export interface ChatSettings {
	model?: { provider: string; id: string };
	thinkingLevel?: ThinkingLevel;
}

export interface CallUsage {
	inputTokens: number | undefined;
	outputTokens: number | undefined;
	cacheReadTokens: number | undefined;
	// OpenRouter bills cache writes for some providers only.
	cacheWriteTokens: number | undefined;
	cacheWrite1hTokens?: number;
	reasoningTokens: number | undefined;
}

export interface TurnUsage {
	id: string;
	messageId: string;
	at: string;
	model: string;
	steps: CallUsage[];
}

export interface ChatSummary {
	id: string;
	title: string;
	createdAt: string;
	updatedAt: string;
	kind: ChatKind;
	messageCount: number;
	archived: boolean;
	ephemeral?: boolean;
	settings?: ChatSettings;
}

export interface ChatListItem extends ChatSummary {
	busy: boolean;
	compacting: boolean;
}
