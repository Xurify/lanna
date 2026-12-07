"use client";

import { useCallback, useMemo, useState } from "react";
import Link from "next/link";
import { TodayLink } from "@/components/today-link";
import { LoaderCircleIcon, PlusIcon, SearchIcon, SparklesIcon, XIcon } from "lucide-react";
import { EmptyState, KeyNote, AddKeyButton } from "@/components/quiet/empty-state";
import { cn } from "@/lib/utils";
import { useActiveLanguage } from "@/components/speech";
import { StoryAudioControl } from "@/components/reading/story-audio";
import { BookList, NextUp, type BookGroup, type ListBook, type ListSlot } from "@/components/reading/book-list";
import { genreInfo, type LibraryEntry, type ReadingState } from "@/src/core";
import { SourcesNote } from "@/components/sources/sources-note";
import { kindOf, COLUMN, sourceMeta } from "./reader-shared";

// ─── The library ────────────────────────────────────────────────────────────

/** Filters appear once there are enough stories to need them; search later still. */
const FILTERS_FROM = 6;
const SEARCH_FROM = 11;

const LEVEL_RANK: Record<string, number> = {
	A1: 1,
	A2: 2,
	B1: 3,
	B2: 4,
	C1: 5,
};
const LEVEL_NAME: Record<string, string> = {
	A1: "Beginner",
	A2: "Elementary",
	B1: "Intermediate",
	B2: "Upper intermediate",
	C1: "Advanced",
};
const readMinutes = (words: number) => Math.max(1, Math.round(words / 80));

export function storyBookMeta(s: Pick<LibraryEntry, "wordCount" | "coverage" | "lastScore">): string {
	const parts = [`about ${readMinutes(s.wordCount)} min`];
	if (s.coverage > 0) parts.push(`${Math.round(s.coverage * 100)}% counted as known`);
	if (s.lastScore) parts.push(`${s.lastScore.correct} of ${s.lastScore.total} right`);
	return parts.join(" · ");
}

export function Shelf({
	state,
	linksBeingRead,
	askingTopic,
	onAskingTopic,
	removeError,
	onOpen,
	onWrite,
	onAdd,
	onOpenPart,
	onRemoveSource,
}: {
	state: ReadingState | null;
	linksBeingRead: number;
	askingTopic: boolean;
	onAskingTopic: (asking: boolean | ((previous: boolean) => boolean)) => void;
	removeError: string | null;
	onOpen: (id: string) => void;
	onWrite: (topic?: string) => void;
	onAdd: () => void;
	onOpenPart: (sourceId: string, part: number, storyId?: string) => void;
	onRemoveSource: (sourceId: string) => void;
}) {
	const lang = useActiveLanguage();
	const library = useMemo(() => state?.library ?? [], [state]);
	const stories = useMemo(() => library.filter((s) => !s.source), [library]);
	const sources = state?.sources ?? [];
	const [level, setLevel] = useState<string>("all");
	const [status, setStatus] = useState<"all" | "unread" | "read">("all");
	const [query, setQuery] = useState("");
	const [topic, setTopic] = useState("");
	const canWrite = state?.canWrite !== false;

	const pick = library.find((s) => s.id === state?.current?.id) ?? stories.find((s) => s.reads === 0);
	const nextBookId = pick?.source?.id ?? pick?.id ?? null;
	const levels = useMemo(
		() => [...new Set(stories.map((s) => s.level))].sort((a, b) => (LEVEL_RANK[a] ?? 9) - (LEVEL_RANK[b] ?? 9)),
		[stories],
	);
	const filtering = level !== "all" || status !== "all" || query.trim() !== "";
	const unread = stories.filter((s) => s.reads === 0).length;

	const storyBook = useCallback(
		(s: LibraryEntry): ListBook => ({
			id: s.id,
			title: s.title,
			titleLang: lang?.code,
			level: s.level,
			state: s.id === nextBookId ? "next" : s.reads > 0 ? "read" : "unread",
			kind: kindOf(s),
			length: `${readMinutes(s.wordCount)} min`,
			meta: storyBookMeta(s),
			about: [s.theme, s.topic].filter(Boolean).join(" "),
			known: s.coverage,
			cover: s.cover,
			newWords: s.newWords,
			actionLabel: s.reads > 0 ? "Read again" : "Read",
			onRead: () => onOpen(s.id),
		}),
		[nextBookId, lang, onOpen],
	);

	const storyGroups = useMemo((): BookGroup[] => {
		const q = query.trim().toLowerCase();
		const shown = stories
			.filter((s) => (level === "all" ? true : s.level === level))
			.filter((s) => (status === "all" ? true : status === "unread" ? s.reads === 0 : s.reads > 0))
			.filter(
				(s) =>
					!q ||
					s.title.toLowerCase().includes(q) ||
					(s.topic ?? "").toLowerCase().includes(q) ||
					(s.genre ? genreInfo(s.genre).label.toLowerCase().includes(q) : false),
			)
			.map(storyBook);
		const shownLevels = levels.filter((l) => shown.some((b) => b.level === l));
		if (shownLevels.length < 2 && levels.length < 2) return shown.length ? [{ label: "", books: shown }] : [];
		return shownLevels.map((l) => ({
			label: l,
			name: LEVEL_NAME[l],
			books: shown.filter((b) => b.level === l),
		}));
	}, [stories, levels, level, status, query, storyBook]);

	const sourceBooks = sources.map((entry): ListBook => ({
		id: entry.id,
		title: entry.title,
		level: entry.level,
		state: entry.id === nextBookId ? "next" : entry.finished ? "read" : "unread",
		beingWritten: entry.preparing,
		kind: entry.site ?? "Your text",
		length: `${entry.read}/${entry.parts}`,
		meta: sourceMeta({ ...entry, site: undefined }),
		about: entry.title,
		progress: entry.read / Math.max(1, entry.parts),
		actionLabel: entry.finished ? "Read again" : `Read part ${entry.nextPart}`,
		onRead: () => onOpenPart(entry.id, entry.nextPart, entry.nextStoryId),
		onRemove: () => onRemoveSource(entry.id),
	}));

	const pickStory = pick && !pick.source ? stories.find((s) => s.id === pick.id) : undefined;
	const nextBook = sourceBooks.find((b) => b.id === nextBookId) ?? (pickStory ? storyBook(pickStory) : undefined);

	const addSlot: ListSlot | undefined = canWrite
		? {
				label: "Add a text",
				hint: "A link or pasted article, at your level",
				icon: <PlusIcon />,
				onClick: onAdd,
				testId: "read-add",
			}
		: undefined;
	const writeSlot: ListSlot | undefined = canWrite
		? {
				label: unread ? "Write another episode" : "Write a new episode",
				hint: "About a topic you pick",
				icon: <SparklesIcon />,
				onClick: () => onAskingTopic((asking) => !asking),
				expanded: askingTopic,
				testId: "read-write-next",
			}
		: undefined;

	const ownShelf = (
		<section className="mt-9" aria-label="Your reading">
			<h2 className="q-sh">
				Your reading
				{sources.length > 0 && <small>{sources.length}</small>}
			</h2>
			{sources.length === 0 && (
				<p className="q-line dim mb-2" data-testid="read-sources-empty">
					An article or a newsletter you mean to read? Add its link or paste the text, and read it here, as easy or as
					hard as you choose.
				</p>
			)}
			{linksBeingRead > 0 && (
				<p
					className="mb-2 flex items-center gap-2 text-[14px] text-ink-2"
					role="status"
					data-testid="read-links-being-read"
				>
					<LoaderCircleIcon className="size-4 animate-spin motion-reduce:animate-none" />
					Reading {linksBeingRead} links. They come onto the shelf as they are read.
				</p>
			)}
			{removeError && (
				<p className="mb-3 font-prose text-sm text-miss" role="alert" data-testid="read-source-remove-error">
					{removeError}
				</p>
			)}
			{(sources.length > 0 || addSlot) && (
				<BookList
					groups={sourceBooks.length ? [{ label: "", books: sourceBooks }] : []}
					slot={addSlot}
					label="Your reading"
					testId="read-sources"
				/>
			)}
			{!canWrite && sources.length === 0 && (
				<div className="mt-3">
					<KeyNote>Your own texts are written with an AI key.</KeyNote>
				</div>
			)}
		</section>
	);

	const storyShelf = stories.length > 0 && (
		<section className="mt-9" aria-label="Stories">
			<h2 className="q-sh">
				Stories
				<small>{stories.length}</small>
			</h2>
			{stories.length >= FILTERS_FROM && (
				<div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-2" data-testid="read-filters">
					<div className="q-segc" role="radiogroup" aria-label="Level">
						{["all", ...levels].map((l) => (
							<button
								key={l}
								type="button"
								role="radio"
								aria-checked={level === l}
								className={cn(level === l && "on")}
								onClick={() => setLevel(l)}
							>
								{l === "all" ? "All" : l}
							</button>
						))}
					</div>
					<div className="q-segc" role="radiogroup" aria-label="Status">
						{(["all", "unread", "read"] as const).map((st) => (
							<button
								key={st}
								type="button"
								role="radio"
								aria-checked={status === st}
								className={cn(status === st && "on")}
								onClick={() => setStatus(st)}
							>
								{st === "all" ? "All" : st === "unread" ? "Unread" : "Read"}
							</button>
						))}
					</div>
				</div>
			)}
			{stories.length >= SEARCH_FROM && (
				<div className="q-jump mb-3 !h-10 !shadow-[0_0_0_1px_var(--q-line-2)]">
					<SearchIcon className="size-4 text-ink-3" />
					<input
						value={query}
						onChange={(e) => setQuery(e.target.value)}
						placeholder="Search by title or topic"
						aria-label="Search stories"
						className="min-w-0 flex-1 bg-transparent text-[14px] outline-none placeholder:text-ink-3"
					/>
				</div>
			)}
			{storyGroups.length > 0 ? (
				<BookList groups={storyGroups} slot={filtering ? undefined : writeSlot} label="Stories" testId="read-library" />
			) : (
				filtering && (
					<EmptyState
						testid="read-filter-empty"
						title="No stories match"
						action={
							<button
								type="button"
								className="q-btn primary"
								onClick={() => {
									setLevel("all");
									setStatus("all");
									setQuery("");
								}}
							>
								Show all stories
							</button>
						}
					>
						<p>Nothing in the library fits those filters. Your other stories are still here.</p>
					</EmptyState>
				)
			)}
			{askingTopic && canWrite && (
				<div className="q-card mt-4 p-4 sm:p-5" data-testid="read-topic-prompt">
					<div className="flex items-center justify-between gap-2">
						<label htmlFor="story-topic" className="text-[14px] font-semibold text-foreground">
							What should it be about? <span className="font-normal text-ink-3">(optional)</span>
						</label>
						<button
							type="button"
							onClick={() => onAskingTopic(false)}
							className="-mr-1.5 rounded-md p-2.5 text-ink-3 hover:bg-well hover:text-foreground"
							aria-label="Close"
						>
							<XIcon className="size-4" />
						</button>
					</div>
					<form
						onSubmit={(e) => {
							e.preventDefault();
							onWrite(topic.trim() || undefined);
						}}
						className="mt-3 flex flex-col gap-2.5 sm:flex-row sm:items-center"
					>
						<input
							id="story-topic"
							type="text"
							value={topic}
							onChange={(e) => setTopic(e.target.value)}
							placeholder="Buying train tickets, meeting a neighbor, finding a flat"
							className="q-field h-10 w-full shrink-0 px-3.5 text-[14px] sm:flex-1 sm:shrink"
							autoFocus
							maxLength={150}
						/>
						<button type="submit" className="q-btn primary shrink-0" data-testid="read-write-submit">
							<SparklesIcon className="size-4" />
							Write episode
						</button>
					</form>
					<div className="mt-3 flex flex-wrap items-center gap-1.5 text-[13px] text-ink-3">
						<span className="font-medium">Ideas:</span>
						{["At the café", "The train station", "At the doctor's", "Finding a flat", "Sunday lunch"].map((idea) => (
							<button
								key={idea}
								type="button"
								onClick={() => {
									setTopic(idea);
									onWrite(idea);
								}}
								className="rounded-md bg-well px-2 py-1 text-foreground hover:bg-well-2"
							>
								{idea}
							</button>
						))}
					</div>
				</div>
			)}
			{!canWrite && (
				<div className="mt-4">
					<KeyNote>New episodes are written with an AI key.</KeyNote>
				</div>
			)}
		</section>
	);

	return (
		<div className="flex flex-1 flex-col overflow-y-auto pb-16 pt-8 [scrollbar-gutter:stable]">
			<div className={cn(COLUMN, "max-w-5xl lanna-rise")} data-testid="read-shelf-list">
				<TodayLink closes />
				<div className="mt-3 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
					<div>
						<h1 className="text-[34px] font-semibold leading-[1.15] tracking-[-0.028em] text-foreground">Read</h1>
						<p className="q-line dim mt-1">
							Stories at your level, and your own articles and newsletters. Tap any word for its meaning.
						</p>
					</div>
					<StoryAudioControl />
				</div>
				{nextBook && (
					<div className="mt-7">
						<NextUp book={nextBook} />
					</div>
				)}

				{stories.length === 0 && sources.length === 0 && (
					<div className="mt-8">
						<EmptyState
							testid="read-empty"
							title="No episodes yet"
							action={
								canWrite ? (
									<button type="button" onClick={() => onWrite()} className="q-btn primary">
										Write the first episode
									</button>
								) : (
									<AddKeyButton />
								)
							}
							secondary={
								<Link href="/" className="q-btn ghost">
									Back to Today
								</Link>
							}
						>
							<p>Episodes are short stories at your level, with every word tappable.</p>
							<p>
								{canWrite
									? "The first one takes about a minute to write, then it is kept here."
									: "They are written with an AI key. Once you add one, your first episode is ready in about a minute."}
							</p>
						</EmptyState>
					</div>
				)}

				{sources.length > 0 ? (
					<>
						{ownShelf}
						{storyShelf}
					</>
				) : (
					<>
						{storyShelf}
						{ownShelf}
					</>
				)}
				<SourcesNote feature="read" className="mt-10" />
			</div>
		</div>
	);
}
