"use client";

import { useCallback, useRef, useState } from "react";
import { ChevronRightIcon } from "lucide-react";
import { ToolContentResponse } from "@/components/ai-elements/message";
import { Button } from "@/components/ui/button";
import { joinDictation, useDictationTarget } from "@/components/dictation";
import { useEnterSubmits } from "@/components/enter-submits";
import { belongsToLayoutAccent } from "@/src/core";
import { cn } from "@/lib/utils";

interface PracticeDockProps {
	problemCallId: string;
	input: { statement: string };
	expanded: boolean;
	onExpand: () => void;
	onSubmit: (text: string) => void;
	onEscape?: () => void;
	compactionRunning?: boolean;
}

export function PracticeDock({
	problemCallId,
	input,
	expanded,
	onExpand,
	onSubmit,
	onEscape,
	compactionRunning = false,
}: PracticeDockProps) {
	const [thinking, setThinking] = useState("");
	const thinkingRef = useRef("");

	useDictationTarget(
		useCallback((t: string) => {
			const v = joinDictation(thinkingRef.current, t);
			thinkingRef.current = v;
			setThinking(v);
		}, []),
		true,
	);

	const submit = () => {
		if (compactionRunning) return;
		const text = thinkingRef.current.trim();
		if (text.length === 0) return;
		thinkingRef.current = "";
		setThinking("");
		onSubmit(text);
	};

	useEnterSubmits(submit);

	if (!expanded) {
		return (
			<button
				type="button"
				data-testid="practice-dock-bar"
				onClick={onExpand}
				className="flex w-full cursor-pointer items-center gap-2 px-4 py-3 text-left text-sm text-muted-foreground transition-colors hover:text-foreground"
			>
				<ChevronRightIcon className="size-4 shrink-0 rotate-90" />
				<span className="font-medium">Problem</span>
				<span className="min-w-0 flex-1 truncate">{input.statement}</span>
			</button>
		);
	}

	return (
		<div data-testid="practice-dock" data-problem={problemCallId}>
			<div className="max-h-[var(--dock-max-h,40vh)] overflow-y-auto px-4 pt-3 pb-2">
				<div className="mb-1 font-ui text-xs font-semibold text-teal-2">Problem</div>
				<div className="lanna-prose text-[15px]">
					<ToolContentResponse>{input.statement}</ToolContentResponse>
				</div>
			</div>

			<div
				data-testid="practice-thinking-field"
				className="m-1.5 rounded-[10px] bg-card shadow-[inset_0_0_0_1px_var(--q-line-2)] transition-shadow focus-within:shadow-[inset_0_0_0_1.5px_var(--q-teal)]"
			>
				<div className="px-2.5 pt-2 font-ui text-xs font-semibold text-ink-3">Your answer</div>
				<textarea
					value={thinking}
					onChange={(e) => {
						thinkingRef.current = e.target.value;
						setThinking(e.target.value);
					}}
					onKeyDown={(event) => {
						if (belongsToLayoutAccent(event.nativeEvent)) return;
						if (event.key === "Escape" && onEscape) {
							event.preventDefault();
							event.stopPropagation();
							onEscape();
							return;
						}
						if (event.key === "Enter" && (!event.shiftKey || event.metaKey || event.ctrlKey)) {
							event.preventDefault();
							submit();
						}
					}}
					placeholder="Answer in the language you are learning. Add your reasoning only if you want to."
					rows={4}
					className={cn(
						"field-sizing-content lanna-input max-h-64 min-h-16 w-full resize-none bg-transparent px-2.5 pb-2 outline-none placeholder:text-muted-foreground",
					)}
				/>
				<div className="flex items-center justify-between gap-2 p-1">
					<span aria-hidden className="pl-1.5 text-xs text-muted-foreground">
						{compactionRunning ? "Summarizing the chat…" : "↵ submits · ⇧↵ newline"}
					</span>
					<Button
						type="button"
						data-testid="practice-send"
						disabled={thinking.trim().length === 0 || compactionRunning}
						onClick={() => submit()}
						className="ml-auto h-9 rounded-[6px] bg-teal px-4 font-ui text-sm font-[550] text-[var(--q-on-teal)] hover:bg-teal-2"
					>
						Check
					</Button>
				</div>
			</div>
		</div>
	);
}
