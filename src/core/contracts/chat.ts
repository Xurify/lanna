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

type TokenCount = "inputTokens" | "outputTokens" | "cacheReadTokens" | "cacheWriteTokens" | "reasoningTokens";

// OpenRouter bills cache writes for some providers only.
export type CallUsage = Record<TokenCount, number | undefined> & { cacheWrite1hTokens?: number };

export interface TurnUsage {
	id: string;
	messageId: string;
	at: string;
	model: string;
	steps: CallUsage[];
}

type ListedFields = "id" | "title" | "createdAt" | "updatedAt" | "ephemeral" | "settings";

export interface ChatSummary extends Pick<ChatRecord, ListedFields> {
	kind: ChatKind;
	messageCount: number;
	archived: boolean;
}

export interface ChatListItem extends ChatSummary {
	busy: boolean;
	compacting: boolean;
}
