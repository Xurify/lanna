"use client";

import { useEffect, useRef, useState } from "react";
import { LoaderCircleIcon } from "lucide-react";
import { DiacriticBar } from "@/components/diacritic-bar";
import { CapLabel } from "@/components/ui/cap-label";
import { Input } from "@/components/ui/input";
import {
	belongsToLayoutAccent,
	HELP_COST,
	isCertain,
	slipXp,
	type FixVerdict,
	type HelpStepId,
	type WritingSlip,
} from "@/src/core";

export interface SlipProgress {
	help: number;
	attempt: string;
	state: "open" | "fixed" | "left";
}

const HELP_LABEL: Record<HelpStepId, string> = {
	question: "Ask me a question",
	rule: "Tell me the rule",
	form: "Show me the form",
};

function invitation(slip: WritingSlip): string {
	if (slip.kind === "unsure") return "Lanna does not know this word. It may be right. Read it once more.";
	if (slip.kind === "mixup") return "This is a word you have mixed up before. Read the sentence once more.";
	return "Something here is not right yet. What would you change?";
}

function reply(verdict: FixVerdict, slip: WritingSlip): string {
	if (verdict.fixed) return "";
	if (verdict.reason === "same") return "That is what you wrote before. Change it, or take a step of help.";
	if (verdict.reason === "empty") return "Write your version first.";
	if (verdict.reason === "unknown-word") return "Lanna does not know that form. Check the spelling.";
	return !verdict.slip || verdict.slip.rule === slip.rule
		? "Not there yet. Try another form."
		: `That solves one thing, but “${verdict.slip.found}” now needs a look.`;
}

export function SlipPanel({
	slip,
	progress,
	position,
	languageTag,
	onProgress,
	onTry,
	onSettled,
}: {
	slip: WritingSlip;
	progress: SlipProgress;
	position: string;
	languageTag: string;
	onProgress: (next: Partial<SlipProgress>) => void;
	onTry: (attempt: string) => Promise<FixVerdict>;
	onSettled: () => void;
}) {
	const [verdict, setVerdict] = useState<FixVerdict | null>(null);
	const [error, setError] = useState("");
	const [busy, setBusy] = useState(false);
	const field = useRef<HTMLInputElement>(null);
	const next = slip.help[progress.help];
	const certain = isCertain(slip);

	useEffect(() => {
		if (window.matchMedia("(pointer: fine)").matches) field.current?.focus({ preventScroll: true });
	}, []);

	const attempt = async () => {
		if (busy) return;
		setBusy(true);
		setError("");
		try {
			const result = await onTry(progress.attempt);
			setVerdict(result);
			if (result.fixed) {
				onProgress({ state: "fixed" });
				onSettled();
			} else field.current?.focus();
		} catch (failure) {
			setError(failure instanceof Error ? failure.message : "The check could not be reached.");
		} finally {
			setBusy(false);
		}
	};
	const message = error || (verdict ? reply(verdict, slip) : "");

	return (
		<section className="q-card p-4 sm:p-6" aria-label={`Spot ${position}`} data-testid="slip-panel">
			<div className="flex items-baseline justify-between gap-4 text-xs text-ink-3">
				<span>Spot {position}</span>
				{certain && (
					<span className="tabular-nums" data-testid="slip-worth">
						{slipXp(slip, progress.help, true)} XP if you fix it now
					</span>
				)}
			</div>
			<p className="text-pretty mt-2 font-prose text-lg leading-relaxed text-foreground">{invitation(slip)}</p>
			{progress.help > 0 && (
				<ol className="mt-4 divide-y divide-border border-y border-border" data-testid="slip-help">
					{slip.help.slice(0, progress.help).map((step) => (
						<li key={step.id} className="py-3 font-prose text-base leading-relaxed text-ink-2">
							{step.text}
						</li>
					))}
				</ol>
			)}
			<form
				className="mt-5"
				onSubmit={(event) => {
					event.preventDefault();
					void attempt();
				}}
			>
				<label htmlFor="slip-fix" className="block text-sm font-semibold text-ink-2">
					Your version
				</label>
				<div className="mt-2 flex flex-wrap items-center gap-2">
					<Input
						ref={field}
						id="slip-fix"
						type="text"
						value={progress.attempt}
						onChange={(event) => {
							onProgress({ attempt: event.target.value });
							setVerdict(null);
							setError("");
						}}
						onKeyDown={(event) => {
							if (belongsToLayoutAccent(event.nativeEvent)) event.stopPropagation();
						}}
						lang={languageTag}
						spellCheck={false}
						autoComplete="off"
						autoCapitalize="off"
						maxLength={200}
						aria-describedby="slip-message"
						aria-invalid={!!message}
						className="h-11 min-w-0 flex-1 basis-56 px-4 font-prose text-lg md:text-lg"
						data-testid="slip-fix"
					/>
					<button type="submit" className="q-btn primary" disabled={busy} data-testid="slip-try">
						{busy && <LoaderCircleIcon className="q-ico animate-spin" aria-hidden="true" />}
						<CapLabel>Check it</CapLabel>
					</button>
				</div>
				<p
					id="slip-message"
					role="status"
					className="text-pretty mt-2 min-h-6 text-sm leading-6 text-miss"
					data-testid="slip-message"
				>
					{message}
				</p>
				<DiacriticBar className="px-0 pb-0 sm:justify-start" />
			</form>
			<div className="mt-4 flex flex-wrap items-center gap-2">
				{next && (
					<button
						type="button"
						className="q-btn sec"
						onClick={() => onProgress({ help: progress.help + 1 })}
						data-testid={`slip-help-${next.id}`}
					>
						<CapLabel>{HELP_LABEL[next.id]}</CapLabel>
						{certain && <span className="cap-center tabular-nums text-ink-3">−{HELP_COST[next.id]} XP</span>}
					</button>
				)}
				<button
					type="button"
					className="q-btn ghost"
					onClick={() => {
						onProgress({ state: "left" });
						onSettled();
					}}
					data-testid="slip-leave"
				>
					<CapLabel>{certain ? "Leave it for now" : "It is right as it is"}</CapLabel>
				</button>
			</div>
		</section>
	);
}
