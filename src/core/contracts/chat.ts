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

export const THINKING_LABEL = "Your thinking";

export const CONCLUDE_ACK_TEXT =
	"Problem concluded. Say your closing words about the learner's work if useful, then END YOUR TURN — no further tool calls. The next problem is NEVER posed here: it waits for the learner's explicit go-ahead (a *Next problem* message, or their own words asking for the next one). Between problems, answer their questions about the concluded one.";

export const NEXT_PROBLEM_TEXT =
	"[NEXT PROBLEM] — the learner's explicit go-ahead: pose the next problem now per the selection rules, or wrap the session in text if the arc is complete.";

export const COMPACTED_HISTORY_HEADER =
	"[SESSION HISTORY COMPACTED] The transcript before this point was summarized to fit the context window; the summary below replaces it. Everything after this message is the verbatim recent transcript.";

export interface ChatSummary {
	id: string;
	title: string;
	createdAt: string;
	updatedAt: string;
	kind: ChatKind;
	messageCount: number;
	pendingProblem: boolean;
	archived: boolean;
	ephemeral?: boolean;
	settings?: ChatSettings;
}

export interface ChatListItem extends ChatSummary {
	busy: boolean;
	compacting: boolean;
}

export interface ArtifactPartProps {
	part: {
		type: string;
		state: string;
		toolCallId: string;
		input?: unknown;
		output?: unknown;
		problemInput?: unknown;
		reveal?: unknown;
	};
}
