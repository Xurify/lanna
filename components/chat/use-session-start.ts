import { useEffect, useRef } from "react";
import type { ChatInput, LannaMessage } from "@/src/core";

interface SessionStartInput {
	initialMessages: LannaMessage[];
	initialPrompt: string | undefined;
	turnInFlight: boolean;
	send: (input: ChatInput) => void;
	continueIfOwed: (record: readonly LannaMessage[]) => void;
}

export function useSessionStart(input: SessionStartInput): void {
	const started = useRef(false);
	useEffect(() => {
		if (started.current) return;
		started.current = true;
		const { initialMessages, initialPrompt, turnInFlight, send, continueIfOwed } = input;
		if (initialPrompt && initialMessages.length === 0) send({ type: "text", text: initialPrompt });
		else if (!turnInFlight) continueIfOwed(initialMessages);
	});
}
