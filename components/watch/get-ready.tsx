"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { LoaderCircleIcon, RepeatIcon, Volume2Icon } from "lucide-react";
import { cn } from "@/lib/utils";
import { CapLabel } from "@/components/ui/cap-label";
import { PRIMARY, QUIET, SMALL } from "@/components/ui/learn-buttons";
import { speak, useActiveLanguage } from "@/components/speech";
import { sfx } from "@/components/lesson/sound";
import { Word } from "@/components/reading/word";
import { groupTokens } from "@/components/reading/reader";
import { GapDrill, type GapOutcome } from "@/components/watch/gap-drill";
import {
	captionLanguageName,
	conciseGloss,
	excerpt,
	formatClock,
	prepReps,
	quotesFor,
	type GapResult,
	type PrepRecord,
	type VideoRecord,
} from "@/src/core";

export interface VideoPrepState {
	record: PrepRecord | null | undefined;
	busy: boolean;
	error: string | null;
	make: (force: boolean) => Promise<void>;
	markDone: (done: NonNullable<PrepRecord["done"]>) => void;
}

export function useVideoPrep(videoId: string): VideoPrepState {
	const [record, setRecord] = useState<PrepRecord | null | undefined>(undefined);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);

	useEffect(() => {
		let live = true;
		setRecord(undefined);
		setError(null);
		void fetch(`/api/watch/prep?id=${encodeURIComponent(videoId)}`)
			.then((response) => (response.ok ? response.json() : { prep: null }))
			.then((body: { prep: PrepRecord | null }) => {
				if (live) setRecord(body.prep);
			})
			.catch(() => {
				if (live) setRecord(null);
			});
		return () => {
			live = false;
		};
	}, [videoId]);

	const make = useCallback(
		async (force: boolean) => {
			setBusy(true);
			setError(null);
			try {
				const response = await fetch("/api/watch/prep", {
					method: "POST",
					headers: { "content-type": "application/json" },
					body: JSON.stringify({ action: "make", videoId, force }),
				});
				const body = (await response.json()) as { prep?: PrepRecord; message?: string };
				if (!response.ok || !body.prep) throw new Error(body.message ?? `HTTP ${response.status}`);
				setRecord(body.prep);
			} catch (errorValue) {
				setError(errorValue instanceof Error ? errorValue.message : String(errorValue));
			} finally {
				setBusy(false);
			}
		},
		[videoId],
	);

	const markDone = useCallback((done: NonNullable<PrepRecord["done"]>) => {
		setRecord((current) => (current ? { ...current, done } : current));
	}, []);

	return { record, busy, error, make, markDone };
}

export function GetReady({ video, canFind, prep }: { video: VideoRecord; canFind: boolean; prep: VideoPrepState }) {
	const lang = useActiveLanguage();
	const [drilling, setDrilling] = useState(false);
	const record = prep.record;

	useEffect(() => {
		setDrilling(false);
	}, [video.id, record?.createdAt]);

	if (!record) return null;

	const name = lang?.english ?? "the language";
	const captions = captionLanguageName(video.source.trackLang);
	const lines = record.lines ?? video.segments;
	const [openQuote, closeQuote] = quotesFor(video.lang);
	const known = Math.round(record.summaryKnown * 100);
	const expected = Math.round(record.summaryExpected * 100);

	return (
		<section className="mt-7" data-testid="watch-prep">
			<div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
				<h2 className="font-ui text-sm font-[600] text-foreground">Before you watch</h2>
				{record.done && (
					<p className="font-prose text-[13px] text-ink-3" data-testid="watch-prep-done">
						Typed {record.done.right} of {record.done.total} right first time ·{" "}
						{new Date(record.done.at).toLocaleDateString(undefined, { day: "numeric", month: "short" })}
					</p>
				)}
			</div>
			<ol className="mt-2.5 flex flex-col gap-3">
				<Step number={1} title="What it's about" testid="watch-prep-about">
					{record.about && <p className="font-prose text-base leading-snug text-foreground">{record.about}</p>}
					{record.parts.length > 0 && (
						<ol className={cn("flex flex-col gap-1.5", record.about && "mt-3")} data-testid="watch-prep-parts">
							{record.parts.map((part) => (
								<li
									key={part.from}
									className="grid grid-cols-[auto_1fr] gap-x-3 font-prose text-[15px] leading-snug text-foreground"
								>
									<span className="pt-px font-ui text-[13px] font-[600] tabular-nums text-ink-3">
										{span(lines, part.from, part.to)}
									</span>
									<span>{part.what}</span>
								</li>
							))}
						</ol>
					)}
					{!record.about && !record.parts.length && (
						<p className="font-prose text-sm text-muted-foreground">No outline matched the lines. Try again.</p>
					)}
				</Step>
				<Step number={2} title="Retold in easy words" testid="watch-prep-summary">
					{record.summary.length ? (
						<Summary
							video={video}
							record={record}
							intro={`${known}% known (${expected}% expected at ${record.level}). Play each line, tap any word for its meaning.`}
						/>
					) : (
						<p className="font-prose text-sm text-muted-foreground">No retelling was generated. Try again.</p>
					)}
				</Step>
				<Step number={3} title="Words to listen for" testid="watch-prep-keys">
					{drilling ? (
						<KeysDrill
							video={video}
							record={record}
							onBack={() => setDrilling(false)}
							onDone={(done) => prep.markDone(done)}
						/>
					) : record.keys.length ? (
						<>
							<p className="font-prose text-sm text-muted-foreground">
								Play each line, then type the word into it.
								{record.lines && ` Translated into ${name} from the ${captions} captions.`}
							</p>
							<ul
								className="mt-3 divide-y divide-border/60 overflow-hidden rounded-lg border bg-background/50"
								data-testid="watch-prep-key-list"
							>
								{record.keys.map((keyWord) => {
									const line = lines.find((segment) => segment.i === keyWord.at);
									const rawGloss = keyWord.gloss ?? keyWord.why;
									const displayGloss = rawGloss ? conciseGloss(rawGloss) : "";
									return (
										<li
											key={`${keyWord.at}-${keyWord.token}`}
											className="flex items-center gap-3 px-3.5 py-2.5"
											data-testid="watch-prep-key"
										>
											<button
												type="button"
												onClick={() => void speak(line?.sk ?? keyWord.text, lang ?? undefined).catch(() => {})}
												aria-label={`Play the line with ${keyWord.text}`}
												title="Play the line"
												className="flex size-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-foreground pointer-coarse:size-10"
											>
												<Volume2Icon className="size-4" />
											</button>
											<span className="min-w-0 flex-1">
												<span className="flex items-baseline gap-2.5">
													<span className="shrink-0 font-ui text-[15px] font-[600] text-foreground" lang={video.lang}>
														{keyWord.text}
													</span>
													<span className="truncate font-prose text-[15px] text-ink-2" title={rawGloss}>
														{displayGloss}
													</span>
												</span>
												{line && (
													<span
														className="mt-0.5 block truncate font-prose text-xs text-ink-3"
														lang={video.lang}
														title={line.sk}
													>
														{openQuote}
														{excerpt(line.sk)}
														{closeQuote}
													</span>
												)}
											</span>
										</li>
									);
								})}
							</ul>
							<button
								type="button"
								onClick={() => setDrilling(true)}
								className={cn(PRIMARY, "mt-3.5 h-10 px-4")}
								data-testid="watch-prep-type"
							>
								{record.done ? "Type them again" : "Type them"}
							</button>
						</>
					) : (
						<p className="font-prose text-sm text-muted-foreground">No key words matched the lines. Try again.</p>
					)}
				</Step>
			</ol>
			<div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1">
				<button
					type="button"
					disabled={prep.busy || !canFind}
					onClick={() => void prep.make(true)}
					className={cn(QUIET, SMALL)}
					data-testid="watch-prep-again"
				>
					{prep.busy ? (
						<LoaderCircleIcon className="size-4 animate-spin" />
					) : (
						<RepeatIcon className="size-4" strokeWidth={1.6} />
					)}
					<CapLabel>{prep.busy ? "Getting ready…" : "Get ready again"}</CapLabel>
				</button>
				{record.linesShown < lines.length && (
					<span className="font-prose text-xs text-ink-3">
						Based on the first {record.linesShown} of {lines.length} lines.
					</span>
				)}
			</div>
			{prep.error && (
				<p className="mt-2 font-prose text-sm text-miss" role="alert">
					{prep.error}
				</p>
			)}
		</section>
	);
}

function Step({
	number,
	title,
	testid,
	children,
}: {
	number: number;
	title: string;
	testid: string;
	children: React.ReactNode;
}) {
	return (
		<li className="rounded-xl border bg-card px-5 py-4" data-testid={testid}>
			<p className="flex items-center gap-2.5 font-ui text-[15px] font-[600] text-foreground">
				<span
					className="flex size-5 shrink-0 items-center justify-center rounded-full bg-well-2 font-ui text-[11px] font-[600] tabular-nums text-ink-2"
					aria-hidden="true"
				>
					{number}
				</span>
				<span>{title}</span>
			</p>
			<div className="mt-2.5">{children}</div>
		</li>
	);
}

function span(lines: readonly { i: number; start: number; end: number }[], from: number, to: number): string {
	const findLine = (index: number) => lines.find((line) => line.i === index);
	const startLine = findLine(from);
	const endLine = findLine(to);
	return startLine && endLine ? `${formatClock(startLine.start)}–${formatClock(endLine.end)}` : "";
}

function Summary({ video, record, intro }: { video: VideoRecord; record: PrepRecord; intro: string }) {
	const lang = useActiveLanguage();
	const langTag = lang?.tag ?? "sk-SK";
	const [english, setEnglish] = useState(false);
	const [popover, setPopover] = useState<{ sentence: number; token: number } | null>(null);
	const [looked, setLooked] = useState<string[]>([]);
	const [playing, setPlaying] = useState<number | null>(null);

	useEffect(() => {
		if (popover === null) return;
		const close = (event: MouseEvent) => {
			const target = event.target as HTMLElement | null;
			if (!target?.closest("[data-word-popover]") && !target?.closest("[data-word]")) setPopover(null);
		};
		const onKey = (event: KeyboardEvent) => event.key === "Escape" && setPopover(null);
		window.addEventListener("mousedown", close);
		window.addEventListener("keydown", onKey);
		return () => {
			window.removeEventListener("mousedown", close);
			window.removeEventListener("keydown", onKey);
		};
	}, [popover]);

	const play = async (index: number) => {
		setPlaying(index);
		try {
			await speak(record.summary[index]!.sk, lang ?? undefined);
		} catch {
			// TTS may be unavailable in the browser; text remains readable.
		} finally {
			setPlaying((current) => (current === index ? null : current));
		}
	};

	return (
		<>
			<p className="font-prose text-sm text-muted-foreground">{intro}</p>
			<ol
				className="mt-3 flex flex-col gap-2"
				data-word-column
				data-word-lookup-enabled="true"
				data-testid="watch-prep-sentences"
			>
				{record.summary.map((sentence, sentenceIndex) => (
					<li key={sentenceIndex} className="flex items-start gap-3" data-testid="watch-prep-sentence">
						<button
							type="button"
							onClick={() => void play(sentenceIndex)}
							aria-label="Play the sentence"
							title="Play the sentence"
							className={cn(
								"mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg transition-colors hover:bg-accent hover:text-foreground",
								playing === sentenceIndex ? "text-teal-2" : "text-muted-foreground",
							)}
						>
							<Volume2Icon className="size-4" />
						</button>
						<span className="min-w-0 flex-1">
							<span
								className={cn(
									"block font-prose text-[18px] leading-[1.5] text-foreground [&_[data-word]]:!py-0",
									playing === sentenceIndex && "text-teal-2",
								)}
								lang={video.lang}
							>
								{groupTokens(sentence.tokens).map((group, groupIndex) =>
									group.space ? (
										<span key={groupIndex}>{sentence.tokens[group.indexes[0]!]!.text}</span>
									) : (
										<span key={groupIndex} className="whitespace-nowrap">
											{group.indexes.map((tokenIndex) => {
												const token = sentence.tokens[tokenIndex]!;
												const key = token.slug ?? token.text.toLocaleLowerCase(langTag);
												return token.word ? (
													<Word
														key={tokenIndex}
														token={token}
														looked={looked.includes(key)}
														open={popover?.sentence === sentenceIndex && popover.token === tokenIndex}
														onOpen={() => {
															setPopover({ sentence: sentenceIndex, token: tokenIndex });
															setLooked((previous) => (previous.includes(key) ? previous : [...previous, key]));
															sfx.tap();
														}}
														onClose={() => setPopover(null)}
													/>
												) : (
													<span key={tokenIndex}>{token.text}</span>
												);
											})}
										</span>
									),
								)}
							</span>
							{english && sentence.en && (
								<span
									className="mt-0.5 block font-prose text-[14px] leading-snug text-ink-3"
									data-testid="watch-prep-en"
								>
									{sentence.en}
								</span>
							)}
						</span>
					</li>
				))}
			</ol>
			<button
				type="button"
				onClick={() => setEnglish((shown) => !shown)}
				className={cn(QUIET, SMALL, "mt-3")}
				aria-pressed={english}
				data-testid="watch-prep-english"
			>
				{english ? "Hide English" : "Show English"}
			</button>
		</>
	);
}

function KeysDrill({
	video,
	record,
	onBack,
	onDone,
}: {
	video: VideoRecord;
	record: PrepRecord;
	onBack: () => void;
	onDone: (done: NonNullable<PrepRecord["done"]>) => void;
}) {
	const reps = useMemo(
		() => prepReps(video, record.keys, record.lines ?? video.segments),
		[video, record.keys, record.lines],
	);
	const save = async (results: GapResult[], activeMs: number): Promise<GapOutcome> => {
		const response = await fetch("/api/watch/prep", {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify({
				action: "finish",
				videoId: video.id,
				results,
				activeMs,
				tz: new Date().getTimezoneOffset(),
			}),
		});
		const body = (await response.json()) as GapOutcome & { message?: string };
		if (!response.ok) throw new Error(body.message ?? `HTTP ${response.status}`);
		onDone({ at: new Date().toISOString(), right: body.right, total: body.total, xp: body.xp });
		return body;
	};
	return (
		<GapDrill
			title="Words"
			lang={video.lang}
			reps={reps}
			onSave={save}
			onBack={onBack}
			backLabel="Back to the words"
			testid="watch-prep-gap"
		/>
	);
}
