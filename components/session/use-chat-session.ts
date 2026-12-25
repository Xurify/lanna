"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { ChatInput, LannaMessage } from "@/src/core";
import { SessionModel } from "./model";
import { isTurnRunning } from "./state";

interface ChatSessionInput {
	chatId: string;
	initialMessages: LannaMessage[];
	initialError?: string;
	initiallyInFlight: boolean;
}

export function useChatSession({ chatId, initialMessages, initialError, initiallyInFlight }: ChatSessionInput) {
	const [model] = useState(() => new SessionModel({ chatId, initialMessages, initialError }));
	const state = useSyncExternalStore(model.subscribe, model.getState, model.getState);

	useEffect(() => {
		if (initiallyInFlight) void model.resumeStream(false);
		return () => model.stop();
	}, [initiallyInFlight, model]);

	useTurnAnnouncement(chatId, isTurnRunning(state.status));
	const actions = useMemo(() => actionsOf(model), [model]);
	return { ...state, ...actions };
}

function useTurnAnnouncement(chatId: string, running: boolean): void {
	const announced = useRef(running);
	useEffect(() => {
		if (running === announced.current) return;
		announced.current = running;
		window.dispatchEvent(new CustomEvent("lanna:turn-state", { detail: { id: chatId, running } }));
	}, [chatId, running]);
}

function actionsOf(model: SessionModel) {
	return {
		send: (input: ChatInput) => void model.send(input),
		stop: () => model.stop(),
		resumeStream: () => void model.resumeStream(),
		continueIfOwed: (record: readonly LannaMessage[]) => void model.continueIfOwed(record),
		setMessages: (record: LannaMessage[], turnError?: string) => model.setMessages(record, turnError),
		adoptRecord: (record: LannaMessage[]) => model.adoptRecord(record),
		clearError: () => model.clearError(),
		setReattachSettled: (listener: () => void) => model.setReattachSettled(listener),
	};
}
