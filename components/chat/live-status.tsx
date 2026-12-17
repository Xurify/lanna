import { useState } from "react";
import { BrailleSpinner } from "@/components/braille-spinner";
import { ChatReplies } from "@/components/chat-replies";
import { HeldLine, TutorWriting } from "@/components/chat-voice";
import type { useDrill } from "@/components/chat-board";
import { Shimmer } from "@/components/ai-elements/shimmer";
import { questionOpen, repeatsEarlierText, type LannaViewMessage } from "@/src/core";
import type { SessionError, SessionKind, SessionStatus } from "@/components/session/state";

export type DrillState = ReturnType<typeof useDrill>;

interface LiveStatusProps {
	kind: SessionKind;
	status: SessionStatus;
	busy: boolean;
	turnInFlight: boolean;
	compacting: boolean;
	error: SessionError | null;
	clearError?: () => void;
	heldAnswer: string | null;
	messages: LannaViewMessage[];
	drill: DrillState;
	onPickReply: (reply: string) => void;
	conversation?: boolean;
}

function friendlySessionError(message: string): string {
	if (/stream body is empty|response ended unexpectedly/i.test(message)) {
		return "The tutor's response was cut off before it started. Try again.";
	}
	if (/Failed to fetch|NetworkError|Load failed|fetch failed|ECONNREFUSED|ENOTFOUND|ETIMEDOUT/i.test(message)) {
		return "Could not reach the server. Check your connection and try again.";
	}
	if (/Unexpected token|JSON\.parse|is not valid JSON|SyntaxError/i.test(message)) {
		return "The server sent an unreadable reply. Try again.";
	}
	if (/^<!DOCTYPE|^<html/i.test(message.trim())) {
		return "The server returned an unexpected error page. Try again.";
	}
	if (/^(The send failed|The steer failed|The dismissal failed|Failed to attach|HTTP \d{3})/i.test(message)) {
		return "Something went wrong talking to the server. Try again.";
	}
	return message;
}

export function LiveStatus({
	kind,
	status,
	busy,
	turnInFlight,
	compacting,
	error,
	clearError,
	heldAnswer,
	messages,
	drill,
	onPickReply,
	conversation,
}: LiveStatusProps) {
	const [dismissed, setDismissed] = useState(false);
	const [previousError, setPreviousError] = useState<SessionError | null>(error);
	const [wasBusy, setWasBusy] = useState(busy);
	if (busy !== wasBusy) {
		setWasBusy(busy);
		if (busy) setDismissed(false);
	}
	if (error !== previousError) {
		setPreviousError(error);
		if (!error || error.message !== previousError?.message) setDismissed(false);
	}
	const visibleError = error && !dismissed ? error : null;
	const awaitingTurn = status === "submitted" || turnInFlight;
	return (
		<>
			{kind === "chat" && heldAnswer !== null && <HeldLine text={heldAnswer} />}
			{kind === "chat" && !conversation && !busy && !compacting && !visibleError && (
				<ChatReplies
					reply={lastReplyText(messages)}
					open={questionOpen(messages) || undefined}
					onPick={onPickReply}
					drill={{ label: drill.label, onDrill: drill.drill, opening: drill.opening }}
				/>
			)}
			{compacting && (
				<span className="flex items-center gap-2 font-ui text-xs font-semibold text-muted-foreground">
					<BrailleSpinner label="Summarizing the chat so far" />
					<Shimmer duration={1}>Summarizing the chat so far…</Shimmer>
				</span>
			)}
			{awaitingTurn && kind === "chat" && <TutorWriting />}
			{awaitingTurn && kind !== "chat" && (
				<span className="flex items-center gap-2 font-ui text-xs font-semibold text-muted-foreground">
					<BrailleSpinner label="Thinking" />
					<Shimmer duration={1}>Thinking…</Shimmer>
				</span>
			)}
			{visibleError && (
				<div
					role="alert"
					className="flex items-start justify-between gap-3 rounded-lg border border-destructive/50 bg-destructive/10 px-3 py-2 text-sm"
				>
					<span>{friendlySessionError(visibleError.message)}</span>
					<button
						type="button"
						onClick={() => {
							clearError?.();
							setDismissed(true);
						}}
						className="shrink-0 font-ui text-xs font-semibold text-foreground underline underline-offset-2 hover:text-destructive"
					>
						Dismiss
					</button>
				</div>
			)}
		</>
	);
}

function lastReplyText(messages: readonly LannaViewMessage[]): string {
	const last = messages.at(-1);
	if (!last || last.role !== "assistant") return "";
	return last.parts
		.flatMap((part, index) => (part.type === "text" && !repeatsEarlierText(last.parts, index) ? [part.text] : []))
		.join("\n\n");
}
