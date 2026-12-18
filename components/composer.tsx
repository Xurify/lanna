"use client";

import { ArrowRightIcon, CornerDownLeftIcon, SquareIcon } from "lucide-react";
import { belongsToLayoutAccent } from "@/src/core";
import { cn } from "@/lib/utils";

export function enterAction(state: {
	busy: boolean;
	canSend: boolean;
	nextProblem?: boolean;
}): "send" | "next" | "none" {
	if (state.busy) return state.canSend ? "send" : "none";
	if (state.canSend) return "send";
	if (state.nextProblem) return "next";
	return "none";
}

export function Composer({
	busy,
	value,
	onChange,
	onSend,
	onStop,
	canSend,
	autoFocus,
	inputRef,
	onEscape,
	onPaste,
	placeholder = "Write to your tutor…",
	nextProblem = false,
	onNext,
	toolbar,
	attachments,
}: {
	toolbar?: React.ReactNode;
	attachments?: React.ReactNode;
	busy: boolean;
	value: string;
	onChange: (v: string) => void;
	onSend: () => void;
	onStop: () => void;
	canSend: boolean;
	autoFocus?: boolean;
	inputRef?: React.RefObject<HTMLTextAreaElement | null>;
	onEscape?: () => void;
	onPaste?: (e: React.ClipboardEvent<HTMLTextAreaElement>) => void;
	placeholder?: string;
	nextProblem?: boolean;
	onNext?: () => void;
}) {
	const act = () => {
		const action = enterAction({ busy, canSend, nextProblem });
		if (action === "send") onSend();
		else if (action === "next") onNext?.();
	};
	return (
		<form
			data-testid="composer"
			className={cn(
				"rounded-xl focus-within:ring-1 focus-within:ring-inset focus-within:ring-ink-3",
				toolbar
					? "grid grid-cols-[minmax(0,1fr)_auto] items-end gap-x-2 px-2 pt-2 pb-2"
					: "flex items-end gap-1.5 p-1.5",
			)}
			onSubmit={(event) => {
				event.preventDefault();
				act();
			}}
		>
			{attachments && <div className={toolbar ? "col-span-2 px-1 pt-1" : "w-full"}>{attachments}</div>}
			<textarea
				ref={inputRef}
				value={value}
				onChange={(e) => onChange(e.target.value)}
				onPaste={onPaste}
				onKeyDown={(event) => {
					if (belongsToLayoutAccent(event.nativeEvent)) return;
					if (event.key === "Escape" && onEscape) {
						event.preventDefault();
						event.stopPropagation();
						onEscape();
						return;
					}
					if (event.key === "Enter" && (event.metaKey || event.ctrlKey || !event.shiftKey)) {
						event.preventDefault();
						act();
					}
				}}
				placeholder={placeholder}
				autoFocus={autoFocus}
				rows={1}
				className={cn(
					"field-sizing-content lanna-input max-h-48 min-h-10 flex-1 resize-none bg-transparent px-2.5 py-2 outline-none placeholder:text-muted-foreground",
					toolbar && "col-span-2 px-3 pt-2 pb-1",
				)}
			/>
			{toolbar && <div className="flex min-w-0 items-center gap-1">{toolbar}</div>}
			{nextProblem && !busy && !canSend ? (
				<button
					type="submit"
					data-testid="next-problem-button"
					aria-label="Next problem"
					className="flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-lg bg-teal px-4 font-ui text-sm font-[550] text-primary-foreground transition-colors hover:bg-teal-2"
				>
					Next problem
					<ArrowRightIcon className="size-4" />
				</button>
			) : busy && !canSend ? (
				<button
					type="button"
					onClick={onStop}
					aria-label="Stop"
					className={cn(
						"flex shrink-0 items-center justify-center bg-well-2 text-foreground transition-colors hover:bg-well",
						toolbar ? "size-9 rounded-full" : "size-10 rounded-lg",
					)}
				>
					<SquareIcon className="size-4" />
				</button>
			) : (
				<button
					type="submit"
					aria-label="Send"
					disabled={!canSend}
					className={cn(
						"flex shrink-0 items-center justify-center bg-teal text-primary-foreground transition-colors hover:bg-teal-2 disabled:opacity-40",
						toolbar ? "size-9 rounded-full" : "size-10 rounded-lg",
					)}
				>
					<CornerDownLeftIcon className="size-5" />
				</button>
			)}
		</form>
	);
}
