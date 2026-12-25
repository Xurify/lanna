import { useState } from "react";
import type { useDrill } from "@/components/chat-board";
import { ChatReplies } from "@/components/chat-replies";
import { HeldLine, TutorWriting } from "@/components/chat-voice";
import type { SessionError, SessionStatus } from "@/components/session/state";
import { questionOpen, repeatsEarlierText, type LannaViewMessage } from "@/src/core";

export interface LiveStatusProps {
	status: SessionStatus;
	busy: boolean;
	turnInFlight: boolean;
	compacting: boolean;
	error: SessionError | null;
	heldAnswer: string | null;
	messages: LannaViewMessage[];
	drill: ReturnType<typeof useDrill>;
	onPickReply: (reply: string) => void;
}

const PLAIN_ERRORS: readonly (readonly [RegExp, string])[] = [
	[
		/stream body is empty|response ended unexpectedly/i,
		"The tutor’s answer was cut off before it started. Send it again.",
	],
	[
		/Failed to fetch|NetworkError|Load failed|fetch failed|ECONNREFUSED|ENOTFOUND|ETIMEDOUT/i,
		"Lanna could not be reached. Check your connection and send it again.",
	],
	[
		/is not valid JSON|SyntaxError|Unexpected token|^\s*<(!DOCTYPE|html)|^The send failed|^Failed to attach|^HTTP \d{3}/i,
		"Something went wrong inside Lanna. Send it again.",
	],
];

export function plainError(message: string): string {
	return PLAIN_ERRORS.find(([pattern]) => pattern.test(message))?.[1] ?? message;
}

export function LiveStatus(props: LiveStatusProps) {
	const { status, busy, turnInFlight, compacting, error, heldAnswer, messages, drill, onPickReply } = props;
	const [dismissed, setDismissed] = useState<SessionError | null>(null);
	const problem = error === dismissed ? null : error;
	const waiting = status === "submitted" || turnInFlight;
	return (
		<>
			{heldAnswer !== null && <HeldLine text={heldAnswer} />}
			{!busy && !compacting && !problem && (
				<ChatReplies
					reply={lastReply(messages)}
					open={questionOpen(messages) || undefined}
					onPick={onPickReply}
					drill={{ label: drill.label, onDrill: drill.drill, opening: drill.opening }}
				/>
			)}
			{compacting ? <TutorWriting>Making notes on the chat so far…</TutorWriting> : waiting && <TutorWriting />}
			{problem && (
				<div
					role="alert"
					className="flex items-start justify-between gap-4 rounded-xl bg-miss-soft px-4 py-3 font-ui text-sm text-foreground"
				>
					<span>{plainError(problem.message)}</span>
					<button
						type="button"
						onClick={() => setDismissed(problem)}
						className="q-hit shrink-0 text-xs font-semibold text-ink-2 underline underline-offset-2 hover:text-foreground"
					>
						Dismiss
					</button>
				</div>
			)}
		</>
	);
}

function lastReply(messages: readonly LannaViewMessage[]): string {
	const last = messages.at(-1);
	if (last?.role !== "assistant") return "";
	return last.parts
		.filter((part, index) => part.type === "text" && !repeatsEarlierText(last.parts, index))
		.map((part) => part.text)
		.join("\n\n");
}
