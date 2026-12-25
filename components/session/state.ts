import type { LannaMessage, LannaViewMessage, LiveExecution } from "../../src/core";

export type SessionStatus = "ready" | "submitted" | "streaming" | "error";

export interface SessionError {
	message: string;
}

export interface SessionState {
	messages: LannaViewMessage[];
	nativeMessages: LannaMessage[];
	status: SessionStatus;
	error: SessionError | null;
}

export interface RunningTurn {
	executions: ReadonlyMap<string, LiveExecution>;
	streamingIds: ReadonlySet<string>;
	streamingMessageId: string | null;
	unfinishedIds: ReadonlySet<string>;
	liveFailureId: string | null;
}

export interface SessionData {
	record: readonly LannaMessage[];
	tail: readonly LannaMessage[];
	turn: RunningTurn;
	status: SessionStatus;
	error: SessionError | null;
	automaticContinuationBlocked: boolean;
}

export type ConsumeEnd = { kind: "done" } | { kind: "settled" } | { kind: "dropped" } | { kind: "aborted" };

export function isTurnRunning(status: SessionStatus): boolean {
	return status === "submitted" || status === "streaming";
}

function emptyRunningTurn(): RunningTurn {
	return {
		executions: new Map(),
		streamingIds: new Set(),
		streamingMessageId: null,
		unfinishedIds: new Set(),
		liveFailureId: null,
	};
}

export function initialSessionData(initialMessages: LannaMessage[], initialError: string | undefined): SessionData {
	return {
		record: initialMessages,
		tail: [],
		turn: emptyRunningTurn(),
		status: "ready",
		error: initialError === undefined ? null : { message: initialError },
		automaticContinuationBlocked: initialError !== undefined,
	};
}
