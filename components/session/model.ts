import type { ChatInput, LannaMessage } from "../../src/core";
import { continuationOwed } from "./continuation";
import { bodyTextOr, chatPath, type Fetch } from "./http";
import { projectSessionState } from "./project";
import { turnFrames } from "./sse";
import { initialSessionData, isTurnRunning, type SessionData, type SessionState, type SessionStatus } from "./state";
import {
	adoptAppend,
	answering,
	beginSubmit,
	cleanSlate,
	failed,
	replaceRecord,
	retireRunningTurn,
	settled,
	withError,
	withStatus,
} from "./transitions";
import { BUSY_TURN_TIMING, postTurnInput, type BusyTurnTiming } from "./turn-post";
import { reduceWireEvent, type WireEvent } from "./wire";

export const CONNECTION_DROPPED = "The connection dropped before the reply was finished.";
const STILL_ANSWERING = "Lanna is still writing the last reply. Send this again once it is done.";
const REPLY_UNREACHABLE = "The reply could not be opened. Try again.";

interface SessionModelOptions {
	chatId: string;
	initialMessages: LannaMessage[];
	initialError?: string;
	fetch?: Fetch;
	timing?: BusyTurnTiming;
}

interface SavedChat {
	messages?: LannaMessage[];
	turnError?: string;
}

export class SessionModel {
	fetch: Fetch;
	private readonly chatId: string;
	private readonly timing: BusyTurnTiming;
	private readonly listeners = new Set<() => void>();
	private data: SessionData;
	private view: SessionState | null = null;
	private connection = new AbortController();
	private announceAlreadySettled: () => void = () => {};

	constructor({ chatId, initialMessages, initialError, fetch, timing = BUSY_TURN_TIMING }: SessionModelOptions) {
		this.chatId = chatId;
		this.timing = timing;
		this.data = initialSessionData(initialMessages, initialError);
		// The browser's native fetch throws "Illegal invocation" unless it is called on the window object.
		this.fetch = fetch ?? ((...request) => globalThis.fetch(...request));
	}

	readonly subscribe = (listener: () => void): (() => void) => {
		this.listeners.add(listener);
		return () => void this.listeners.delete(listener);
	};

	readonly getState = (): SessionState => (this.view ??= projectSessionState(this.data));

	get status(): SessionStatus {
		return this.data.status;
	}

	setReattachSettled(listener: () => void): void {
		this.announceAlreadySettled = listener;
	}

	async send(input: ChatInput): Promise<void> {
		if (isTurnRunning(this.data.status)) return;
		await this.connect(async (signal) => {
			this.commit(beginSubmit(this.data, input));
			await this.post(input);
			signal.throwIfAborted();
			await this.follow(signal, true);
		});
	}

	async continueIfOwed(record: readonly LannaMessage[]): Promise<void> {
		if (continuationOwed(this.data, record)) await this.send({ type: "continue" });
	}

	async resumeStream(readRecordFirst = true): Promise<void> {
		await this.connect((signal) => this.follow(signal, readRecordFirst));
	}

	stop(): void {
		this.connection.abort();
		this.commit(settled(this.data));
	}

	setMessages(record: LannaMessage[], turnError?: string): void {
		this.commit(replaceRecord(this.data, record, turnError));
	}

	adoptRecord(record: LannaMessage[]): void {
		this.commit(adoptAppend(this.data, record));
	}

	clearError(): void {
		this.commit(withError(this.data, null));
	}

	applyWireEvent(event: Record<string, unknown>): boolean {
		const { data, acted } = reduceWireEvent(this.data, event as WireEvent);
		this.commit(data);
		return acted;
	}

	private commit(next: SessionData): void {
		if (next === this.data) return;
		this.data = next;
		this.view = null;
		for (const listener of this.listeners) listener();
	}

	private async connect(work: (signal: AbortSignal) => Promise<void>): Promise<void> {
		this.connection.abort();
		const connection = new AbortController();
		this.connection = connection;
		try {
			await work(connection.signal);
		} catch (error) {
			if (!connection.signal.aborted) this.commit(failed(this.data, error));
		}
	}

	private async post(input: ChatInput): Promise<void> {
		const response = await postTurnInput(this.fetch, this.chatId, input, this.timing);
		if (response.status === 409) throw new Error(STILL_ANSWERING);
		if (!response.ok) throw new Error(await bodyTextOr(response, `The message was not sent (${response.status}).`));
		await response.body?.cancel().catch(() => {});
	}

	private async follow(signal: AbortSignal, readRecordFirst: boolean): Promise<void> {
		if (!readRecordFirst) this.commit(cleanSlate(this.data));
		this.commit(withStatus(this.data, "submitted"));
		if (readRecordFirst) await this.loadRecord(signal);
		if (await this.readReply(signal)) return;
		if (await this.readReplyAgain(signal).catch(() => false)) return;
		throw new Error(CONNECTION_DROPPED);
	}

	private async readReplyAgain(signal: AbortSignal): Promise<boolean> {
		this.commit(withStatus(this.data, "submitted"));
		await this.loadRecord(signal);
		return this.readReply(signal);
	}

	private async loadRecord(signal: AbortSignal): Promise<void> {
		const response = await this.fetch(chatPath(this.chatId), { signal });
		const saved: SavedChat = response.ok ? await response.json() : {};
		signal.throwIfAborted();
		this.commit(
			Array.isArray(saved.messages) ? replaceRecord(this.data, saved.messages, saved.turnError) : cleanSlate(this.data),
		);
	}

	private async readReply(signal: AbortSignal): Promise<boolean> {
		const response = await this.fetch(chatPath(this.chatId, "/stream"), { signal });
		signal.throwIfAborted();
		if (!response.ok) throw new Error(await bodyTextOr(response, REPLY_UNREACHABLE));
		try {
			for await (const frame of turnFrames(response)) {
				signal.throwIfAborted();
				if (frame.type === "turn-settled") this.announceAlreadySettled();
				if (frame.type === "turn-settled" || frame.type === "end") {
					this.commit(settled(this.data));
					return true;
				}
				if (this.applyWireEvent(frame)) this.commit(answering(this.data));
			}
			signal.throwIfAborted();
			return false;
		} finally {
			if (!signal.aborted) this.commit(retireRunningTurn(this.data));
		}
	}
}
