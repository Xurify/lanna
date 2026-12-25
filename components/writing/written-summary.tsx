"use client";

import Link from "next/link";
import { useState } from "react";
import { LoaderCircleIcon } from "lucide-react";
import { SettingsLink } from "@/components/settings/settings-link";
import { Stat, Stats } from "@/components/task-frame";
import { CapLabel } from "@/components/ui/cap-label";
import type { WritingFeedback, WritingOutcome, WritingTarget } from "@/src/core";

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function WrittenSummary({
	outcome,
	languageTag,
	targets,
	feedbackReady,
	onAgain,
}: {
	outcome: WritingOutcome;
	languageTag: string;
	targets: readonly WritingTarget[];
	feedbackReady: boolean;
	onAgain: () => void;
}) {
	const { text } = outcome;
	return (
		<div data-testid="write-summary">
			<h1
				tabIndex={-1}
				className="text-balance text-3xl font-semibold leading-tight tracking-[-0.025em] text-foreground"
			>
				{outcome.duplicate ? "You already saved this text today" : "Your text is saved"}
			</h1>
			<p
				lang={languageTag}
				className="text-pretty mt-6 whitespace-pre-wrap font-prose text-xl leading-[1.8] text-foreground [overflow-wrap:anywhere]"
				data-testid="written-final"
			>
				{text.final}
			</p>
			<Stats className="mt-8 max-w-none">
				<Stat label="Words written" value={String(text.words)} />
				{outcome.known > 0 && <Stat label="Different words you already know well" value={String(outcome.known)} />}
				{outcome.alone > 0 && <Stat label="Spots you fixed on your own" value={String(outcome.alone)} />}
				{outcome.helped > 0 && <Stat label="Spots you fixed with help" value={String(outcome.helped)} />}
				{outcome.left > 0 && <Stat label="Spots left for another day" value={String(outcome.left)} />}
				{!outcome.duplicate && <Stat label="XP" value={`+${outcome.summaryXp}`} />}
			</Stats>
			{(text.slips.length > 0 || outcome.queued.length > 0) && (
				<p className="text-pretty mt-5 text-sm leading-relaxed text-ink-2" data-testid="written-follow-up">
					{text.slips.length > 0 && (
						<>
							{count(text.slips.length, "spot is", "spots are")} kept in{" "}
							<Link href="/mistakes" className="text-teal underline underline-offset-4">
								Mistakes
							</Link>
							.{" "}
						</>
					)}
					{outcome.queued.length > 0 && `${count(outcome.queued.length, "word comes", "words come")} back in Review.`}
				</p>
			)}
			{targets.length > 0 && <ModelFeedback text={text.final} targets={targets} ready={feedbackReady} />}
			<div className="mt-9 flex flex-wrap items-center justify-end gap-2">
				<button type="button" className="q-btn sec" onClick={onAgain} data-testid="write-again">
					<CapLabel>Write another</CapLabel>
				</button>
				<Link href="/" className="q-btn primary" data-testid="write-today">
					<CapLabel>Back to Today</CapLabel>
				</Link>
			</div>
		</div>
	);
}

function ModelFeedback({ text, targets, ready }: { text: string; targets: readonly WritingTarget[]; ready: boolean }) {
	const [busy, setBusy] = useState(false);
	const [reply, setReply] = useState<WritingFeedback | null>(null);
	const [error, setError] = useState("");
	const ask = async () => {
		setBusy(true);
		setError("");
		try {
			const response = await fetch("/api/writing", {
				method: "POST",
				headers: { "content-type": "application/json" },
				body: JSON.stringify({ slugs: targets.map((target) => target.slug), text }),
			});
			const data = (await response.json()) as WritingFeedback & { message?: string };
			if (!response.ok) throw new Error(data.message ?? "The model could not be reached.");
			setReply(data);
		} catch (failure) {
			setError(failure instanceof Error ? failure.message : "The model could not be reached.");
		} finally {
			setBusy(false);
		}
	};
	return (
		<section className="mt-8 border-t border-border pt-5" aria-live="polite" data-testid="writing-feedback">
			<h2 className="text-balance text-sm font-semibold text-ink-2">Did the words fit?</h2>
			{reply ? (
				<>
					<p className="text-pretty mt-2 whitespace-pre-wrap font-prose text-base leading-relaxed text-foreground">
						{reply.feedback}
					</p>
					<p className="text-pretty mt-3 text-xs text-ink-3">
						AI can miss details. Writing here does not mark these words as learned.
					</p>
				</>
			) : ready ? (
				<>
					<p className="text-pretty mt-2 text-sm leading-relaxed text-ink-2">
						Lanna checked the forms on this device. Your Cheap model can also say whether you used the words
						meaningfully. Only this text and the words are sent.
					</p>
					<button
						type="button"
						className="q-btn sec mt-3"
						disabled={busy}
						onClick={() => void ask()}
						data-testid="writing-check"
					>
						{busy && <LoaderCircleIcon className="q-ico animate-spin" aria-hidden="true" />}
						<CapLabel>{busy ? "Reading your text…" : "Ask the model"}</CapLabel>
					</button>
				</>
			) : (
				<p className="text-pretty mt-2 text-sm text-ink-2" data-testid="writing-ai-off">
					The forms are checked without AI.{" "}
					<SettingsLink className="text-teal underline underline-offset-4">Set up the Cheap model</SettingsLink> to ask
					whether you used the words meaningfully.
				</p>
			)}
			{error && (
				<p role="alert" className="text-pretty mt-3 text-sm text-miss">
					{error}
				</p>
			)}
		</section>
	);
}
