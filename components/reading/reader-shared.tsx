"use client";
import Link from "next/link";
import { XIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { difficultyInfo } from "@/components/reading/add-reading-dialog";
import { genreInfo, MAX_SOURCE_WORDS, type SourceEntry, type StoryRecord, type StorySource } from "@/src/core";
import { fillStyle } from "@/components/ui/fill";

export function kindOf(story: Pick<StoryRecord, "genre" | "episode" | "source">): string {
	if (story.source) return `Part ${story.source.part} of ${story.source.parts}`;
	return (story.genre ?? "robo") === "robo" ? `Episode ${story.episode}` : genreInfo(story.genre!).label;
}

export interface Outcome {
	xp: number;
	correct: number;
	total: number;
	queued: string[];
	reread: boolean;
}

export const COLUMN = "mx-auto w-full max-w-3xl px-6";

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

export function TopBar({ story, step, progress }: { story: StoryRecord; step: string; progress: number }) {
	return (
		<div className="lanna-drag lanna-wco-gutter shrink-0 select-none">
			<div className={cn(COLUMN, "flex h-16 items-center gap-4 pt-2")}>
				{/* The 12px padding makes a 44px touch target; the matching margin keeps the icon on the text edge. */}
				<Link
					href="/"
					aria-label="Leave the story"
					className="-ml-3 rounded-lg p-3 text-muted-foreground transition-colors hover:bg-well hover:text-foreground"
				>
					<XIcon className="size-5" />
				</Link>
				<div className="min-w-0 flex-1">
					<p className="truncate text-[14px] font-[600] text-foreground">
						{kindOf(story)} · <span className="text-ink-3">{step}</span>
					</p>
					<div
						role="progressbar"
						aria-valuemin={0}
						aria-valuemax={100}
						aria-valuenow={Math.round(progress * 100)}
						className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-well-2"
					>
						<div className="lanna-fill rounded-full bg-teal" style={fillStyle(Math.max(0.02, progress))} />
					</div>
				</div>
			</div>
		</div>
	);
}

function newWordList(words: ReadonlyArray<string | { sk?: string; lemma?: string }>): string[] {
	return words.map((w) => (typeof w === "string" ? w : (w.sk ?? w.lemma ?? ""))).filter(Boolean);
}

/** One line of what a story is: level, length, new words, share of words the app counts as known. Parts that do not exist are left out. */
export function storyMeta(s: {
	level: string;
	wordCount: number;
	coverage: number;
	newWords: ReadonlyArray<string | { sk?: string; lemma?: string }>;
}): string {
	const parts = [s.level, `about ${Math.max(1, Math.round(s.wordCount / 80))} min`];
	const fresh = newWordList(s.newWords);
	if (fresh.length) parts.push(`${fresh.length} new ${fresh.length === 1 ? "word" : "words"}`);
	if (s.coverage > 0) parts.push(`${Math.round(s.coverage * 100)}% of words counted as known`);
	return parts.join(" · ");
}

const partsWord = (parts: number) => `${parts} ${parts === 1 ? "part" : "parts"}`;

export function sourceMeta(entry: SourceEntry): string {
	const notStarted =
		entry.written > 0 ? "not started" : entry.preparing ? "part 1 is being written" : "not written yet";
	const progress = entry.finished
		? `read · ${partsWord(entry.parts)}`
		: entry.read === 0
			? `${partsWord(entry.parts)} · ${notStarted}`
			: `part ${entry.nextPart} of ${entry.parts} is next`;
	return [
		entry.site,
		progress,
		entry.difficulty === "level" ? null : difficultyInfo(entry.difficulty, "").label.toLowerCase(),
		entry.shortened ? "a shorter version" : null,
		entry.truncated ? `only its first ${MAX_SOURCE_WORDS.toLocaleString("en-US")} words` : null,
	]
		.filter(Boolean)
		.join(" · ");
}

export function sourceLine(source: StorySource): string {
	const from = `“${source.title}”${source.site ? ` · ${source.site}` : ""}`;
	if (source.difficulty === "full") return `Not simplified, from ${from}`;
	return `Retold ${source.difficulty === "harder" ? "a step above your level" : "at your level"} from ${from}`;
}
