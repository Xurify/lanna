"use client";

import { useEffect } from "react";
import type { LannaMessage, LannaViewMessage } from "@/src/core";
import type { SessionKind } from "@/components/session/state";
import type { ChatDictation } from "@/components/chat/use-chat-dictation";
import { useLatest } from "@/components/chat/use-latest";
import { useVoiceQueueSnapshot } from "@/components/chat/voice-queue";
import { setVoiceMode, useVoiceModeSetting } from "@/components/chat/voice-setting";
import { useVoiceSession } from "@/components/chat/voice-session";

export { setVoiceMode, useVoiceModeSetting };

interface VoiceModeInput {
	chatId: string;
	title: string;
	kind: SessionKind;
	messages: LannaViewMessage[];
	nativeMessages: LannaMessage[];
	busy: boolean;
	error: string | null;
	dictation: ChatDictation;
	canAnswer: boolean;
	sendAnswer: () => void;
}

export function useVoiceMode({
	chatId,
	title,
	kind,
	messages,
	nativeMessages,
	busy,
	error,
	dictation,
	canAnswer,
	sendAnswer,
}: VoiceModeInput) {
	const session = useVoiceSession();
	const on = useVoiceModeSetting();
	const queue = useVoiceQueueSnapshot();
	const latest = useLatest({
		chatId,
		title,
		kind,
		messages,
		nativeMessages,
		busy,
		error,
		dictation,
		canAnswer,
		sendAnswer,
	});

	const registerActiveChat = session?.registerActiveChat;
	const syncActiveChat = session?.syncActiveChat;

	useEffect(() => {
		if (!registerActiveChat) return;
		registerActiveChat(latest.current);
		return () => {
			registerActiveChat(null);
		};
	}, [chatId, registerActiveChat, latest]);

	useEffect(() => {
		syncActiveChat?.(latest.current);
	}, [syncActiveChat, latest, title, kind, messages, nativeMessages, busy, error, dictation, canAnswer, sendAnswer]);

	return {
		on,
		speaking: queue.speaking,
		paused: queue.paused,
	};
}

export interface VoiceMode {
	on: boolean;
	speaking: boolean;
	paused?: boolean;
}
