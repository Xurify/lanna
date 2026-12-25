import type { RefObject } from "react";
import { CornerDownLeftIcon, SquareIcon } from "lucide-react";
import { ChatAttachMenu } from "@/components/chat-attach-menu";
import type { ChatDictation } from "@/components/chat/use-chat-dictation";
import { DiacriticBar } from "@/components/diacritic-bar";
import { DictationButton } from "@/components/dictation";
import { DraftField, useDraftField } from "@/components/draft-field";
import { cn } from "@/lib/utils";
import { questionOpen, type DraftParts, type LannaViewMessage } from "@/src/core";

interface ComposerProps {
	busy: boolean;
	messages: LannaViewMessage[];
	draft: DraftParts;
	onDraft: (text: string) => void;
	inputRef: RefObject<HTMLTextAreaElement | null>;
	dictation: ChatDictation;
	canSend: boolean;
	onSend: () => void;
	onStop: () => void;
}

const ROUND_BUTTON = "q-hit flex size-9 shrink-0 items-center justify-center rounded-full transition-colors";

export function Composer(props: ComposerProps) {
	const { busy, messages, draft, onDraft, inputRef, dictation, canSend, onSend, onStop } = props;
	const field = useDraftField({ draft, onDraft, inputRef });
	const send = () => {
		if (canSend) onSend();
	};
	return (
		<form
			data-testid="composer"
			className="p-2"
			onSubmit={(event) => {
				event.preventDefault();
				send();
			}}
		>
			<DraftField
				field={field}
				dictation={dictation}
				onSend={send}
				label="Write to your tutor"
				placeholder={invitation(busy, messages)}
				attachmentsClass="px-1 pb-1"
				className="lanna-input max-h-48 min-h-11 px-3 py-2 placeholder:text-ink-3"
			/>
			<div className="flex items-center gap-1">
				<DictationButton dictation={dictation} iconOnly />
				<ChatAttachMenu compact {...field.attachMenu} />
				<DiacriticBar className="min-w-0 flex-1 px-0 pb-0 sm:justify-start" />
				{busy && !canSend ? (
					<button
						type="button"
						onClick={onStop}
						aria-label="Stop"
						className={cn(ROUND_BUTTON, "bg-well-2 text-foreground hover:bg-well")}
					>
						<SquareIcon className="size-4" />
					</button>
				) : (
					<button
						type="submit"
						aria-label="Send"
						disabled={!canSend}
						className={cn(ROUND_BUTTON, "bg-teal text-primary-foreground hover:bg-teal-2 disabled:opacity-40")}
					>
						<CornerDownLeftIcon className="size-5" />
					</button>
				)}
			</div>
		</form>
	);
}

function invitation(busy: boolean, messages: LannaViewMessage[]): string {
	if (busy) return "Write ahead while the tutor writes";
	return questionOpen(messages) ? "Write your answer" : "Ask something else";
}
