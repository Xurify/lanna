"use client";

import { useEffect, useMemo } from "react";
import Link from "next/link";
import { cn } from "@/lib/utils";
import { PRIMARY, SECONDARY } from "@/components/ui/learn-buttons";
import {
	endEnterBlocked,
	EnterHint,
	NotSaved,
	PAGE_TIME_HOW,
	PracticeTime,
	Stat,
	Stats,
	TaskEnd,
} from "@/components/task-frame";
import { QIcon } from "@/components/quiet/icon";
import { useActiveLanguage } from "@/components/speech";
import {
	cheersFor,
	gradeAnswers,
	languageByCode,
	readingSupport,
	type ReadingState,
	type StoryRecord,
	type StorySource,
	type StoryToken,
} from "@/src/core";
import { SourcesNote } from "@/components/sources/sources-note";
import { kindOf, type Outcome } from "./reader-shared";

export function End({
	failed,
	refused,
	onRetrySave,
	story,
	tapped,
	answers,
	outcome,
	practiceMs,
	saving,
	onAgain,
	onNext,
	onOpenPart,
	nextPartStoryId,
	onShelf,
	canWrite,
	unreadLeft,
}: {
	story: StoryRecord;
	tapped: string[];
	answers: number[];
	outcome: Outcome | null;
	practiceMs: number | null;
	saving: boolean;
	failed: boolean;
	refused: boolean;
	onRetrySave: () => void;
	onAgain: () => void;
	onNext: () => void;
	onOpenPart: (sourceId: string, part: number, storyId?: string) => void;
	nextPartStoryId?: string;
	onShelf: () => void;
	canWrite: boolean;
	unreadLeft: boolean;
}) {
	const lang = useActiveLanguage();
	const storyLang = languageByCode(story.lang) ?? lang ?? undefined;
	const storyTag = storyLang?.tag ?? "sk-SK";
	const language = lang?.english ?? "the language";
	const source = story.source;
	const hasNextPart = !!source && source.part < source.parts;
	const openNextPart = () => source && onOpenPart(source.id, source.part + 1, nextPartStoryId);
	const looked = useMemo(() => {
		const seen = new Set<string>();
		const out: StoryToken[] = [];
		for (const t of story.sentences.flatMap((s) => s.tokens)) {
			const key = t.slug ?? t.text.toLocaleLowerCase(storyTag);
			if (!t.word || !tapped.includes(key) || seen.has(key)) continue;
			seen.add(key);
			out.push(t);
		}
		return out;
	}, [story, tapped, storyTag]);
	useEffect(() => {
		const onKey = (e: KeyboardEvent) => {
			if (e.key === "Enter" && outcome && !endEnterBlocked(e)) {
				e.preventDefault();
				if (hasNextPart) openNextPart();
				else if (unreadLeft) onNext();
				else onShelf();
			}
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	});
	const graded = outcome ?? gradeAnswers(story.questions, answers);
	const total = graded.total;
	const reread = outcome?.reread ?? false;
	const support = readingSupport(tapped.length, (saving || failed) && !reread ? undefined : outcome?.reread);
	const cheers = cheersFor(lang?.code);
	const cheer = cheers ? (total > 0 && graded.correct === total ? cheers.perfect : cheers.done) : null;
	const notCounted = refused ? "Not counted" : "Not counted yet";
	const original = source ? story.original : undefined;
	const hasSide = !!original || story.newWords.length > 0 || looked.length > 0;
	return (
		<TaskEnd
			testId="read-end"
			wide={hasSide}
			hint={
				failed ? (
					<NotSaved onRetry={onRetrySave} busy={saving} refused={refused} />
				) : (
					<EnterHint>
						{hasNextPart ? "for the next part" : unreadLeft ? "for the next story" : "for the library"}
					</EnterHint>
				)
			}
			actions={
				<>
					<Link href="/" className={SECONDARY}>
						Today
					</Link>
					<button type="button" onClick={onAgain} className={SECONDARY}>
						Read again
					</button>
					{hasNextPart ? (
						<button type="button" onClick={openNextPart} className={PRIMARY} data-testid="read-next-part">
							Next part
						</button>
					) : unreadLeft ? (
						<button type="button" onClick={onNext} className={PRIMARY}>
							Next story
						</button>
					) : (
						<button type="button" onClick={onShelf} className={PRIMARY} data-testid="read-shelf">
							Open the library
						</button>
					)}
				</>
			}
		>
			<div className={cn("lanna-end", hasSide && "lanna-end-split")}>
				<header className="min-w-0 [grid-area:head]">
					<p className="q-date flex items-center gap-1.5">
						<QIcon name="read" className="text-teal" />
						<span className="truncate">{source ? source.title : "Read"}</span>
					</p>
					<h1 className="q-title mt-1.5" data-testid="read-end-heading">
						{cheer ? (
							<>
								<span lang={lang?.code}>{cheer.text}</span>{" "}
								<span className="ml-1 font-ui text-[15px] font-[550] tracking-normal text-ink-2">{cheer.gloss}</span>
							</>
						) : (
							endHeading(source, reread)
						)}
					</h1>
					<div className="mt-2 flex min-h-7 flex-wrap items-center gap-x-3.5 gap-y-1.5">
						<p className="q-line dim" data-testid="read-end-where">
							{endWhere(story, reread)} · <span lang={lang?.code}>{story.title}</span>
						</p>
						{source && source.parts > 1 && (
							<ol className="q-dots ml-0" aria-label={`${source.part} of ${source.parts} parts read`}>
								{Array.from({ length: source.parts }, (_, i) => (
									<li key={i} className={cn("h-1 w-8 rounded-full", i < source.part ? "bg-teal" : "bg-well-2")} />
								))}
							</ol>
						)}
					</div>
				</header>

				<section
					className={cn("mt-10 [grid-area:score]", hasSide && "lg:sticky lg:top-16 lg:self-start")}
					aria-label="Your score"
					data-testid="read-end-score"
				>
					<p className="flex items-baseline gap-2.5">
						<span className="font-ui text-[52px] font-semibold leading-none tracking-[-0.045em] tabular-nums text-foreground">
							{total ? `${graded.correct} of ${total}` : story.wordCount}
						</span>
						<span className="font-ui text-[15px] font-[550] text-ink-2">
							{total ? "questions right" : "words read"}
						</span>
					</p>
					<p className="mt-2 text-sm font-medium text-ink-2" data-testid="read-end-support">
						{support}
					</p>
					{total > 0 && (reread || tapped.length > 0) && (
						<p className="mt-1 font-prose text-sm text-ink-3">
							Only first reads without lookups count toward your Reading score in Progress.
						</p>
					)}
					<PracticeTime ms={practiceMs} how={PAGE_TIME_HOW} />
					<Stats className="mt-7 max-w-none">
						<Stat
							label="XP"
							value={saving || !outcome ? null : failed ? notCounted : `+${outcome.xp}`}
							ink={failed ? "text-ink-3" : "text-teal-2"}
						/>
						{total > 0 && <Stat label="Words read" value={String(story.wordCount)} />}
						<Stat
							label="Added to Review"
							value={
								saving || !outcome
									? null
									: failed
										? notCounted
										: outcome.queued.length > 0
											? `${outcome.queued.length} ${outcome.queued.length === 1 ? "word" : "words"}`
											: "None"
							}
							ink={failed ? "text-ink-3" : undefined}
						/>
						<Stat label="Words counted as known" value={`${Math.round(story.coverage * 100)}%`} />
					</Stats>
					<p className="mt-3 font-prose text-[13px] leading-relaxed text-ink-3">
						The share of known words is the app's estimate, not a measure of what you understood.
						{source &&
							(source.difficulty === "full"
								? ` This part was put into ${language} by a model, which can get a point wrong.`
								: " This part was retold by a model, which can leave a point out or get one wrong.")}
					</p>
				</section>

				{hasSide && (
					<div className="mt-12 flex min-w-0 flex-col gap-10 [grid-area:list] lg:mt-10">
						{original && (
							<section aria-labelledby="read-original-title">
								<h2 id="read-original-title" className="q-sh mb-0">
									The original of this part
								</h2>
								<p className="mt-1 font-prose text-[14px] text-ink-3">
									Read it now to check what you understood.
									{source?.url && (
										<>
											{" "}
											<a
												href={source.url}
												target="_blank"
												rel="noopener noreferrer"
												className="whitespace-nowrap text-ink-2 underline decoration-line-2 underline-offset-[3px] hover:text-foreground"
											>
												Open the page
											</a>
										</>
									)}
								</p>
								<p
									className="mt-4 whitespace-pre-line font-prose text-[16px] leading-relaxed text-ink-2 select-text"
									data-testid="read-original"
								>
									{original}
								</p>
							</section>
						)}
						{(story.newWords.length > 0 || looked.length > 0) && (
							<div className="grid gap-x-10 gap-y-8 sm:grid-cols-2">
								{story.newWords.length > 0 && (
									<section>
										<h2 className="q-sh">New words</h2>
										<ul className="flex flex-col gap-1">
											{story.newWords.slice(0, 8).map((w) => (
												<li key={w.lemma} className="font-prose text-base leading-snug">
													<span className="font-[600] text-foreground" lang={lang?.code}>
														{w.lemma}
													</span>{" "}
													<span className="text-ink-3">{w.gloss}</span>
												</li>
											))}
										</ul>
									</section>
								)}
								{looked.length > 0 && (
									<section>
										<h2 className="q-sh">You looked up</h2>
										<ul className="flex flex-col gap-1">
											{looked.slice(0, 8).map((t) => (
												<li key={t.slug ?? t.text} className="font-prose text-base leading-snug">
													<span className="font-[600] text-foreground" lang={lang?.code}>
														{t.lemma ?? t.text}
													</span>{" "}
													<span className="text-ink-3">{t.gloss ?? ""}</span>
												</li>
											))}
											{looked.length > 8 && (
												<li className="font-prose text-sm text-ink-3">and {looked.length - 8} more</li>
											)}
										</ul>
									</section>
								)}
							</div>
						)}
					</div>
				)}
			</div>
			<SourcesNote feature="read" className="mt-14" />
			{!unreadLeft && !hasNextPart && canWrite && (
				<p className="mt-3 font-prose text-xs text-ink-3">
					New stories are written in the background and wait in the library.
				</p>
			)}
		</TaskEnd>
	);
}

function endHeading(source: StorySource | undefined, reread: boolean): string {
	if (!source) return reread ? "Episode read again!" : "Episode read!";
	if (reread) return `Part ${source.part} of ${source.parts} read again!`;
	return source.part === source.parts ? "You read the whole text!" : `Part ${source.part} of ${source.parts} read!`;
}

function endWhere(story: StoryRecord, reread: boolean): string {
	const source = story.source;
	if (source && source.part === source.parts && source.parts > 1 && !reread) return `All ${source.parts} parts read`;
	return `${kindOf(story)} read${reread ? " again" : ""}`;
}

export function nextPartStoryId(state: ReadingState | null, story: StoryRecord): string | undefined {
	const entry = story.source && state?.sources?.find((s) => s.id === story.source!.id);
	return entry && entry.nextPart === story.source!.part + 1 ? entry.nextStoryId : undefined;
}
