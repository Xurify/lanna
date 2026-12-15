"use client";

import { ToolContentResponse } from "@/components/ai-elements/message";
import { cn } from "@/lib/utils";
import type { ArtifactPartProps } from "@/src/core";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { ThinkingBlock } from "@/components/thinking-block";
import { usePopoverDismiss } from "@/components/popover-dismiss";

export interface PracticeThinkingData {
	problemCallId: string;
	commit?: boolean;
	text: string;
}

export function ProblemCard({ part }: ArtifactPartProps) {
	const input = (part.input ?? {}) as { statement?: string };
	const statement = typeof input.statement === "string" ? input.statement : "";
	return (
		<div data-testid="problem-card" className="lanna-card-enter my-1 q-card p-4">
			<div className="mb-1 text-[12.5px] font-semibold text-ink-3">Problem</div>
			<div className="lanna-prose text-[15px]">
				<ToolContentResponse>{statement}</ToolContentResponse>
			</div>
		</div>
	);
}

const OUTCOME_LABEL: Record<string, string> = {
	solved: "Solved",
	solvedWithHints: "Solved with hints",
	movedOn: "Moved on",
	surrendered: "Gave up",
	dismissed: "Dismissed",
};

const OUTCOME_CHIP: Record<string, string> = {
	solved: "bg-teal-wash text-teal-2",
	solvedWithHints: "bg-teal-wash text-teal-2",
	movedOn: "bg-well-2 text-ink-3",
	surrendered: "bg-miss-soft text-miss",
	dismissed: "bg-well-2 text-ink-3",
};

export function ConcludeCard({ part }: ArtifactPartProps) {
	const input = (part.input ?? {}) as {
		outcome?: string;
		verdict?: string;
		solutionReveal?: string;
		evidence?: string;
	};
	const outcome = typeof input.outcome === "string" ? input.outcome : "";
	const evidence = input.evidence === "checked" || input.evidence === "judgment" ? input.evidence : null;
	const verdict = typeof input.verdict === "string" ? input.verdict : "";
	const reveal =
		typeof part.reveal === "string"
			? part.reveal
			: typeof input.solutionReveal === "string"
				? input.solutionReveal
				: "";

	if (outcome === "dismissed") {
		return (
			<div data-testid="conclude-card" className="my-1 px-1 text-sm text-muted-foreground">
				Problem dismissed.
			</div>
		);
	}

	return (
		<div data-testid="conclude-card" className="lanna-card-enter relative my-1 q-card p-4">
			<div className="mb-1 flex items-center gap-2 text-[12.5px] font-semibold text-ink-3">
				Concluded
				{(OUTCOME_LABEL[outcome] ?? "") !== "" && outcome !== "dismissed" && (
					<span className={cn("rounded px-1.5 py-0.5", OUTCOME_CHIP[outcome] ?? OUTCOME_CHIP.movedOn)}>
						{OUTCOME_LABEL[outcome]}
					</span>
				)}
				{evidence && (
					<span
						data-testid="conclude-evidence"
						className={cn(
							"ml-auto rounded px-1.5 py-0.5 normal-case tracking-normal",
							evidence === "checked" ? "bg-teal-wash text-teal-2" : "bg-well-2 text-ink-3",
						)}
					>
						{evidence === "checked" ? "Checked in the dictionary" : "Tutor's judgment, not checked"}
					</span>
				)}
			</div>
			{verdict.length > 0 && (
				<div className="text-sm text-ink-3">
					<ToolContentResponse>{verdict}</ToolContentResponse>
				</div>
			)}
			{reveal.length > 0 && (
				<>
					<div className="my-3 border-t" />
					<div>
						<div className="mb-0.5 text-[12.5px] font-semibold text-ink-3">Model solution</div>
						<div className="lanna-prose text-[15px]">
							<ToolContentResponse>{reveal}</ToolContentResponse>
						</div>
					</div>
				</>
			)}
			<MetadataPopover
				concludeInput={input}
				problemInput={(part.problemInput ?? {}) as { mode?: unknown; target?: unknown }}
			/>
		</div>
	);
}

function MetadataPopover({
	concludeInput,
	problemInput,
}: {
	concludeInput: { outcome?: string; rung?: unknown; missClass?: unknown; retest?: unknown };
	problemInput: { mode?: unknown; target?: unknown };
}) {
	const [open, setOpen] = useState(false);
	const triggerRef = useRef<HTMLButtonElement | null>(null);
	const rootRef = useRef<HTMLDivElement | null>(null);
	const [anchor, setAnchor] = useState<{ top: number; left: number } | null>(null);
	const [names] = useState<Record<string, string> | null>(null);
	const targets = Array.isArray(problemInput.target)
		? problemInput.target.filter((t): t is string => typeof t === "string")
		: [];
	usePopoverDismiss(rootRef, open, () => setOpen(false));
	useEffect(() => {
		if (!open) return;
		const close = () => setOpen(false);
		window.addEventListener("scroll", close, { capture: true, passive: true });
		return () => window.removeEventListener("scroll", close, { capture: true });
	}, [open]);

	const mode = typeof problemInput.mode === "string" ? problemInput.mode : "";
	const rung = typeof concludeInput.rung === "string" ? concludeInput.rung : "";
	const miss = typeof concludeInput.missClass === "string" ? concludeInput.missClass : "";
	const retest = typeof concludeInput.retest === "boolean" ? concludeInput.retest : undefined;
	const outcome = typeof concludeInput.outcome === "string" ? concludeInput.outcome : "";
	if (!mode && targets.length === 0 && !rung && !miss && retest === undefined) return null;

	return (
		<div ref={rootRef} className="relative mt-3">
			<button
				type="button"
				data-testid="metadata-toggle"
				ref={triggerRef}
				onClick={() => {
					setOpen((v) => {
						if (v) return false;
						const r = triggerRef.current?.getBoundingClientRect();
						if (r) {
							const left = Math.max(8, Math.min(r.left, window.innerWidth - 328));
							setAnchor({ top: r.bottom + 8, left });
						}
						return true;
					});
				}}
				aria-expanded={open}
				className="flex items-center gap-1 text-[12.5px] font-semibold text-ink-3 transition-colors hover:text-foreground"
			>
				Details
			</button>
			{open &&
				anchor &&
				createPortal(
					<div
						data-testid="metadata-box"
						// overflow: hidden clips absolutely positioned children; a fixed element portaled to body escapes the clip.
						style={{ position: "fixed", top: anchor.top, left: anchor.left }}
						className="z-50 w-80 max-w-[calc(100vw-1rem)] q-card p-4 text-left shadow-raise-hi"
					>
						<dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-xs">
							<dt className="text-muted-foreground">Mode</dt>
							<dd className="font-mono">{mode || "—"}</dd>
							<dt className="text-muted-foreground">Targets</dt>
							<dd className="font-mono">
								{targets.length === 0 ? (
									"untagged"
								) : (
									<span>
										{targets.map((t, i) => (
											<span key={t}>
												{i > 0 && ", "}
												{names?.[t] ?? t}
											</span>
										))}
									</span>
								)}
							</dd>
							<dt className="text-muted-foreground">Outcome</dt>
							<dd className="font-mono">{outcome || "—"}</dd>
							<dt className="text-muted-foreground">Hint rung</dt>
							<dd className="font-mono">{rung || "none"}</dd>
							<dt className="text-muted-foreground">Miss class</dt>
							<dd className="font-mono">{miss || "none"}</dd>
							<dt className="text-muted-foreground">Retest</dt>
							<dd className="font-mono">{retest === undefined ? "—" : retest ? "yes" : "no"}</dd>
						</dl>
					</div>,
					document.body,
				)}
		</div>
	);
}

export function ThinkingCard({ data }: { data: PracticeThinkingData }) {
	return <ThinkingBlock testId="thinking-card" label="Your thinking" text={data.text} defaultOpen />;
}
