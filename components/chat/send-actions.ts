import type { ChatDictation } from "@/components/chat/use-chat-dictation";
import type { ChatInput } from "@/src/core";

interface SenderInput {
	busy: boolean;
	compacting: boolean;
	dictation: ChatDictation;
	textRef: { readonly current: string };
	applyText: (text: string) => void;
	unsentRef: { current: string | null };
	send: (input: ChatInput) => void;
	hold: (text: string) => void;
}

export function senderFor(input: SenderInput) {
	const sendDraft = () => {
		const text = input.textRef.current.trim();
		if (text === "") return;
		input.applyText("");
		if (input.busy) {
			input.hold(text);
			return;
		}
		input.unsentRef.current = text;
		input.send({ type: "text", text });
	};
	return {
		send: () => {
			if (input.compacting) return;
			if (input.dictation.active) void input.dictation.finish().then(sendDraft);
			else sendDraft();
		},
		pickReply: (text: string) => {
			if (!input.busy && !input.compacting) input.send({ type: "text", text });
		},
	};
}
