"use client";

import dynamic from "next/dynamic";
import { useState } from "react";
import { XIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { PRIMARY } from "@/components/ui/learn-buttons";
import { DiacriticBar } from "@/components/diacritic-bar";
import { useActiveLanguage } from "@/components/speech";
import { type VideoRecord, SENTENCE_MAX_CHARS, type SentenceTarget } from "@/src/core";
import { fillStyle } from "@/components/ui/fill";

export const MenuShell = dynamic(() => import("@/components/menu-shell").then((module) => module.MenuShell), {
	ssr: false,
});

export interface Outcome {
	xp: number;
	correct: number;
	total: number;
	gotFirst: number;
	gotAfter: number;
	missed: number;
	queued: string[];
	rewatch: boolean;
	summary: { todayXp: number; dailyGoal: number; streak: { days: number } };
}

export const COLUMN = "mx-auto w-full max-w-3xl px-6";
export const SLOW_RATE = 0.75;

// ─── Chrome ─────────────────────────────────────────────────────────────────

export function Frame({ children, strip = true }: { children: React.ReactNode; strip?: boolean }) {
	return (
		<>
			<div className="fixed inset-y-0 right-0 left-0 z-40 flex flex-col bg-background md:left-[var(--sidebar-cols,3.25rem)]">
				{strip && <div className="lanna-drag absolute inset-x-0 top-0 h-13" aria-hidden="true" />}
				{children}
			</div>
		</>
	);
}

export function TopBar({
	video,
	step,
	progress,
	onShelf,
	right,
}: {
	video: VideoRecord;
	step: string;
	progress: number;
	onShelf: () => void;
	right?: React.ReactNode;
}) {
	const lang = useActiveLanguage();
	return (
		<div className="lanna-drag lanna-wco-gutter shrink-0 select-none">
			<div className={cn(COLUMN, "flex h-16 items-center gap-4 pt-2")}>
				<button
					type="button"
					onClick={onShelf}
					aria-label="Back to your videos"
					title="Back to your videos"
					className="-ml-1.5 rounded-lg p-1.5 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
					data-testid="watch-leave"
				>
					<XIcon className="size-5" />
				</button>
				<div className="min-w-0 flex-1">
					<p className="truncate font-ui text-sm font-[600] text-foreground" lang={lang?.code}>
						{video.title} <span className="text-muted-foreground">· {step}</span>
					</p>
					<div
						role="progressbar"
						aria-valuemin={0}
						aria-valuemax={100}
						aria-valuenow={Math.round(progress * 100)}
						className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-accent"
					>
						<div className="lanna-fill rounded-full bg-teal" style={fillStyle(Math.max(0.02, progress))} />
					</div>
				</div>
				{right}
			</div>
		</div>
	);
}

// ─── The end ────────────────────────────────────────────────────────────────

/** A verdict on one sentence, as the server answers it. */
interface SentenceReply {
	ok: boolean;
	corrected: string;
	why: string;
	cached: boolean;
	xp: number;
}

/** The end's sentence step: one sentence for each word the video gave
 *  (docs/plans/watch-sentences.md). The meaning shows after the first try. */
export function SentenceStep({ videoId, targets }: { videoId: string; targets: SentenceTarget[] }) {
	return (
		<section className="mt-10 text-left" data-testid="watch-sentences">
			<h2 className="q-sh">Use the words</h2>
			<p className="mt-1 font-prose text-sm text-ink-3">
				Write one sentence with each word, in any form. The meaning shows after your first try.
			</p>
			<ol className="mt-4 flex flex-col gap-3">
				{targets.map((t) => (
					<SentenceRow key={t.lemma} videoId={videoId} target={t} />
				))}
			</ol>
		</section>
	);
}

function SentenceRow({ videoId, target }: { videoId: string; target: SentenceTarget }) {
	const lang = useActiveLanguage();
	const [text, setText] = useState("");
	const [busy, setBusy] = useState(false);
	const [reply, setReply] = useState<SentenceReply | null>(null);
	const [error, setError] = useState<string | null>(null);
	const accepted = reply?.ok === true;
	const submit = async (event: React.FormEvent) => {
		event.preventDefault();
		const sentence = text.trim();
		if (busy || accepted || !sentence) return;
		setBusy(true);
		setError(null);
		try {
			const response = await fetch("/api/watch", {
				method: "POST",
				headers: { "content-type": "application/json" },
				body: JSON.stringify({
					action: "sentence",
					videoId,
					lemma: target.lemma,
					sentence,
					tz: new Date().getTimezoneOffset(),
				}),
			});
			const body = (await response.json().catch(() => ({}))) as Partial<SentenceReply> & { message?: string };
			if (!response.ok || typeof body.ok !== "boolean") {
				throw new Error(
					typeof body?.message === "string" && body.message
						? body.message
						: "Could not check your sentence. Try again.",
				);
			}
			setReply(body as SentenceReply);
		} catch (caughtError) {
			setError(
				caughtError instanceof Error && caughtError.message
					? caughtError.message
					: "Could not check your sentence. Try again.",
			);
		} finally {
			setBusy(false);
		}
	};
	return (
		<li className="q-card px-4 py-3.5" data-testid="watch-sentence">
			<p className="font-ui text-[17px] font-[600] text-foreground" lang={lang?.code}>
				{target.lemma}
			</p>
			<p className="mt-1 font-prose text-sm text-ink-3" lang={lang?.code}>
				From the video: {target.line}
			</p>
			{reply && (
				<p className="mt-1 font-prose text-sm text-muted-foreground" data-testid="watch-sentence-meaning">
					{target.gloss ? `Meaning: ${target.gloss}` : "No meaning in the dictionary for this word."}
				</p>
			)}
			<form onSubmit={submit} className="mt-3 flex flex-col gap-2 sm:flex-row">
				<input
					value={text}
					onChange={(event) => setText(event.target.value)}
					disabled={accepted || busy}
					lang={lang?.code}
					autoComplete="off"
					spellCheck={false}
					maxLength={SENTENCE_MAX_CHARS}
					placeholder="Write a sentence"
					aria-label={`A sentence with ${target.lemma}`}
					className="q-field h-11 min-w-0 flex-1 rounded-lg px-4 font-ui text-[15px]"
					data-testid="watch-sentence-input"
				/>
				{!accepted && (
					<button
						type="submit"
						disabled={busy || !text.trim()}
						className={cn(PRIMARY, "h-11 px-5")}
						data-testid="watch-sentence-check"
					>
						{busy ? "Checking…" : "Check"}
					</button>
				)}
			</form>
			{!accepted && <DiacriticBar variant="keys" className="mt-2" />}
			{error && (
				<p className="mt-2 font-prose text-sm text-miss" role="alert">
					{error}
				</p>
			)}
			{reply && (
				<p className="mt-2 font-prose text-sm text-foreground" data-testid="watch-sentence-result">
					{reply.ok ? `Good.${reply.xp ? ` +${reply.xp} XP` : ""}` : `Not yet. ${reply.why}`}
					{!reply.ok && reply.corrected && reply.corrected !== text.trim() && (
						<>
							<br />
							Try: <span lang={lang?.code}>{reply.corrected}</span>
						</>
					)}
				</p>
			)}
		</li>
	);
}
