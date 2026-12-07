"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { LanguagesIcon, PauseIcon, PlayIcon, XIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { IconSwap } from "@/components/ui/icon-swap";
import { prefetchSpeechQueue, speak, SpeechNotice, stopSpeaking, useActiveLanguage } from "@/components/speech";
import { sfx, soundOn } from "@/components/lesson/sound";
import { Word } from "@/components/reading/word";
import { languageByCode, storySpeech, type StoryRecord, type StorySentence, type StoryToken } from "@/src/core";
import { kindOf, sourceLine } from "./reader-shared";

// ─── The text ───────────────────────────────────────────────────────────────

/** Opening marks (Slovak „, parentheses, « ¿ ¡) stay with the word after them; closing marks and punctuation stay with the word before. */
const OPENERS = /^[„([«¡¿]+$/;

/**
 * The tokens of a sentence as groups that cannot break inside: a word with the punctuation that touches
 * it, so a full stop or a closing quote is never left alone at the start of a line. Whitespace between
 * groups stays breakable.
 */
export function groupTokens(tokens: readonly StoryToken[]): Array<{ indexes: number[]; space: boolean }> {
	const groups: Array<{ indexes: number[]; space: boolean }> = [];
	let pending: number[] = [];
	for (let i = 0; i < tokens.length; i++) {
		const t = tokens[i]!;
		if (/^\s+$/.test(t.text)) {
			if (pending.length) {
				groups.push({ indexes: pending, space: false });
				pending = [];
			}
			groups.push({ indexes: [i], space: true });
		} else if (t.word) {
			groups.push({ indexes: [...pending, i], space: false });
			pending = [];
		} else if (OPENERS.test(t.text)) {
			pending.push(i);
		} else {
			const last = groups[groups.length - 1];
			if (last && !last.space) last.indexes.push(i);
			else groups.push({ indexes: [i], space: false });
		}
	}
	if (pending.length) groups.push({ indexes: pending, space: false });
	return groups;
}

export function Text({
	story,
	tapped,
	onTap,
	onDone,
	onLibrary,
}: {
	story: StoryRecord;
	tapped: string[];
	onTap: (key: string) => void;
	onDone?: () => void;
	onLibrary: () => void;
}) {
	const lang = useActiveLanguage();
	const storyLang = languageByCode(story.lang) ?? lang ?? undefined;
	const storyTag = storyLang?.tag ?? "sk-SK";
	const [playing, setPlaying] = useState<number | null>(null);
	const [all, setAll] = useState(false);
	const [showTranslation, setShowTranslation] = useState(false);
	const [large, setLarge] = useState(false);
	const [popover, setPopover] = useState<{
		sentence: number;
		token: number;
	} | null>(null);
	const stop = useRef(false);
	const sentenceRefs = useRef<(HTMLElement | null)[]>([]);

	useEffect(() => {
		const languageCode = storyLang?.code ?? story.lang;
		if (!languageCode || story.sentences.length === 0) return;
		const initialBatch = story.sentences.slice(0, 3).map((sentence) => ({
			text: sentence.sk,
			options: storySpeech(story, sentence),
		}));
		if (initialBatch.length > 0) prefetchSpeechQueue(initialBatch, languageCode);
	}, [story, storyLang]);

	useEffect(() => {
		if (playing === null) return;
		const languageCode = storyLang?.code ?? story.lang;
		if (!languageCode) return;
		const upcoming = story.sentences.slice(playing + 1, playing + 4).map((sentence) => ({
			text: sentence.sk,
			options: storySpeech(story, sentence),
		}));
		if (upcoming.length > 0) prefetchSpeechQueue(upcoming, languageCode);
	}, [story, storyLang, playing]);

	const playAll = async () => {
		if (all) {
			stop.current = true;
			stopSpeaking();
			setAll(false);
			setPlaying(null);
			return;
		}
		if (!soundOn()) return;
		stop.current = false;
		setAll(true);
		const scrollBehavior = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
		for (let i = 0; i < story.sentences.length; i++) {
			if (stop.current) break;
			setPlaying(i);
			sentenceRefs.current[i]?.scrollIntoView({ behavior: scrollBehavior, block: "nearest" });
			await speak(story.sentences[i]!.sk, storyLang, storySpeech(story, story.sentences[i]!)).catch(() => {});
		}
		setAll(false);
		setPlaying(null);
	};

	useEffect(() => {
		return () => {
			stop.current = true;
			stopSpeaking();
		};
	}, []);

	useEffect(() => {
		if (!popover) return;
		const close = (e: MouseEvent) => {
			const t = e.target as HTMLElement | null;
			if (!t?.closest("[data-word-popover]") && !t?.closest("[data-word]")) setPopover(null);
		};
		const onKey = (e: KeyboardEvent) => e.key === "Escape" && setPopover(null);
		window.addEventListener("mousedown", close);
		window.addEventListener("keydown", onKey);
		return () => {
			window.removeEventListener("mousedown", close);
			window.removeEventListener("keydown", onKey);
		};
	}, [popover]);

	// Space plays or pauses; T shows or hides the translation.
	useEffect(() => {
		const onKey = (e: KeyboardEvent) => {
			const target = e.target as HTMLElement | null;
			if (target?.tagName === "INPUT" || target?.tagName === "TEXTAREA" || popover) return;
			if (e.code === "Space") {
				e.preventDefault();
				void playAll();
			} else if (e.key.toLowerCase() === "t") {
				e.preventDefault();
				setShowTranslation((v) => !v);
			}
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	});

	// Narration runs on as a paragraph; a speaker's lines are one block under the speaker's name.
	interface StoryBlock {
		speaker?: string;
		sentences: { sentence: StorySentence; index: number }[];
	}
	const blocks: StoryBlock[] = [];
	for (let i = 0; i < story.sentences.length; i++) {
		const s = story.sentences[i]!;
		const speaker = s.who && s.who.toLowerCase() !== "narrator" ? s.who : undefined;
		const last = blocks[blocks.length - 1];
		if (s.startsParagraph && i > 0) {
			blocks.push({ speaker, sentences: [{ sentence: s, index: i }] });
		} else if (last && last.speaker === speaker) {
			last.sentences.push({ sentence: s, index: i });
		} else {
			blocks.push({ speaker, sentences: [{ sentence: s, index: i }] });
		}
	}

	const minutes = Math.max(1, Math.round(story.wordCount / 80));

	return (
		<div className="flex flex-1 flex-col overflow-hidden">
			<div className="lanna-drag lanna-wco-gutter shrink-0 select-none">
				<div className="mx-auto flex h-16 w-full max-w-[40rem] items-center gap-3 px-6 pt-2">
					<Link
						href="/"
						aria-label="Leave the story"
						className="-ml-3 rounded-lg p-3 text-muted-foreground transition-colors hover:bg-well hover:text-foreground"
					>
						<XIcon className="size-5" />
					</Link>
					<p className="min-w-0 flex-1 truncate text-[14px] font-[600] text-foreground" lang={lang?.code}>
						{story.title}
					</p>
					<button type="button" onClick={onLibrary} className="q-btn ghost">
						Library
					</button>
					<button
						type="button"
						onClick={() => setLarge((v) => !v)}
						aria-pressed={large}
						className="q-btn ghost !px-2.5"
						title="Text size"
					>
						<span className="text-[13px]">A</span>
						<span className="-ml-1 text-[17px] leading-none">A</span>
					</button>
				</div>
			</div>

			<div className="flex-1 overflow-y-auto pb-32 pt-4 sm:pt-8 [scrollbar-gutter:stable]">
				<article
					className="mx-auto w-full max-w-[40rem] px-6 lanna-rise"
					data-testid="read-text"
					data-word-lookup-enabled="true"
				>
					<header className="mb-8">
						<p className="text-[13px] text-ink-3">
							{kindOf(story)} · {story.level} · about {minutes} min
						</p>
						<h1
							className="mt-2 text-[34px] font-semibold leading-[1.15] tracking-[-0.028em] text-foreground"
							lang={lang?.code}
						>
							{story.title}
						</h1>
						{story.source && (
							<p className="mt-2 text-[13px] text-ink-3" data-testid="read-source-attribution">
								{sourceLine(story.source)}
							</p>
						)}
					</header>

					<div className="flex flex-col gap-6">
						{blocks.map((block, bi) => (
							<div key={bi}>
								{block.speaker && (
									<p className="mb-1 select-none text-[13px] font-[600] text-ink-3" data-testid="read-speaker">
										{block.speaker}
									</p>
								)}
								<p
									className={cn(
										"font-prose text-foreground [&_[data-word]]:!py-0",
										large
											? "text-[24px] leading-[1.6] max-sm:text-[21px]"
											: "text-[21px] leading-[1.6] max-sm:text-[19px]",
									)}
									lang={lang?.code}
								>
									{block.sentences.map(({ sentence: s, index: i }) => (
										<span
											key={i}
											ref={(el) => {
												sentenceRefs.current[i] = el;
											}}
											className={cn("transition-colors duration-150", playing === i && "text-teal-2")}
											data-testid="read-sentence"
										>
											{groupTokens(s.tokens).map((g, gi) =>
												g.space ? (
													<span key={gi}>{s.tokens[g.indexes[0]!]!.text}</span>
												) : (
													<span key={gi} className="whitespace-nowrap">
														{g.indexes.map((j) => {
															const t = s.tokens[j]!;
															return t.word ? (
																<Word
																	key={j}
																	token={t}
																	looked={tapped.includes(t.slug ?? t.text.toLocaleLowerCase(storyTag))}
																	open={popover?.sentence === i && popover.token === j}
																	onOpen={() => {
																		setPopover({ sentence: i, token: j });
																		onTap(t.slug ?? t.text.toLocaleLowerCase(storyTag));
																		sfx.tap();
																	}}
																	onClose={() => setPopover(null)}
																/>
															) : (
																<span key={j}>{t.text}</span>
															);
														})}
													</span>
												),
											)}{" "}
										</span>
									))}
								</p>
								{showTranslation && (
									<p className="mt-2 text-[15px] leading-relaxed text-ink-3 select-text" data-testid="read-translation">
										{block.sentences.map((s) => s.sentence.en).join(" ")}
									</p>
								)}
							</div>
						))}
					</div>

					{story.newWords.length > 0 && (
						<section className="mt-12" data-testid="read-new-words" aria-label="New words">
							<h2 className="q-sh">New words</h2>
							<ul className="flex flex-col gap-1.5">
								{story.newWords.map((w) => (
									<li key={w.lemma} className="text-[16px]">
										<span className="font-[600] text-foreground" lang={lang?.code}>
											{w.lemma}
										</span>
										<span className="text-ink-3"> · {w.gloss}</span>
									</li>
								))}
							</ul>
						</section>
					)}
				</article>
			</div>

			<div className="absolute inset-x-0 bottom-0 z-30 bg-background px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 shadow-[0_-1px_0_var(--q-line)]">
				<div className="mx-auto flex w-full max-w-[40rem] flex-col items-center gap-1.5">
					<SpeechNotice />
					<div className="flex w-full items-center justify-center gap-2">
						<button
							type="button"
							onClick={() => void playAll()}
							className="q-btn sec"
							data-testid="read-play-all"
							aria-pressed={all}
						>
							<IconSwap
								activeKey={all ? "pause" : "play"}
								icons={[
									{ key: "play", icon: <PlayIcon className="size-4 translate-x-[0.5px] fill-current" /> },
									{ key: "pause", icon: <PauseIcon className="size-4 fill-current" /> },
								]}
							/>
							{all ? "Pause" : "Play all"}
						</button>
						<button
							type="button"
							onClick={() => setShowTranslation((v) => !v)}
							aria-pressed={showTranslation}
							className={cn("q-btn sec max-sm:!px-3", showTranslation && "t")}
							title="Show or hide the English (T)"
						>
							<LanguagesIcon className="size-4" />
							<span className="max-sm:sr-only">Translation {showTranslation ? "on" : "off"}</span>
						</button>
						<button type="button" onClick={onDone} className="q-btn primary" data-testid="read-done">
							{story.questions.length
								? `Answer ${story.questions.length} ${story.questions.length === 1 ? "question" : "questions"}`
								: "Done"}
						</button>
					</div>
				</div>
			</div>
		</div>
	);
}
