import { useCallback } from "react";
import type { LannaMessage } from "@/src/core";

interface SessionRecordInput {
	chatId: string;
	setMessages: (record: LannaMessage[], turnError?: string) => void;
	continueIfOwed: (record: readonly LannaMessage[]) => void;
	adoptRecord: (record: LannaMessage[]) => void;
}

interface SavedChat {
	messages: LannaMessage[];
	turnError?: string;
}

async function savedChat(chatId: string): Promise<SavedChat | null> {
	try {
		const response = await fetch(`/api/chats/${chatId}`);
		return response.ok ? ((await response.json()) as SavedChat) : null;
	} catch {
		return null;
	}
}

export function useSessionRecord({ chatId, setMessages, continueIfOwed, adoptRecord }: SessionRecordInput) {
	const syncFromServer = useCallback(async () => {
		const saved = await savedChat(chatId);
		if (!saved) return;
		setMessages(saved.messages, saved.turnError);
		continueIfOwed(saved.messages);
	}, [chatId, setMessages, continueIfOwed]);

	const adoptAppendOnly = useCallback(async () => {
		const saved = await savedChat(chatId);
		if (saved) adoptRecord(saved.messages);
	}, [chatId, adoptRecord]);

	return { syncFromServer, adoptAppendOnly };
}
