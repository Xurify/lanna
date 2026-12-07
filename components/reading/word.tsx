"use client";

/**
 * A tappable word (2026-10-28) — shared by the Read and
 * Watch tasks. The popover under (or above) the word shows the dictionary
 * form, the form "here", the gloss, the part of speech and whether the word
 * is new to the learner. A fresh word carries a dotted underline so the eye
 * knows where the new ground is; a word looked up keeps a faint mark.
 */

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { BookmarkCheckIcon, CheckIcon, ExternalLinkIcon, PlusIcon, StarIcon, Volume2Icon } from "lucide-react";
import { cn } from "@/lib/utils";
import { speak, useActiveLanguage } from "@/components/speech";
import { useWordTranslationMode } from "@/components/settings/word-translation-mode";
import { translationEngineLabel, type StoryToken, type TranslationEngine } from "@/src/core";
import { wordLinks } from "@/components/words/word-links";

interface LookupFallback {
	slug?: string;
	lemma?: string;
	gloss?: string;
	surfaceGloss?: string;
	googleTranslation?: string;
	translatedBy?: TranslationEngine;
	langCode?: string;
	langTag?: string;
	langEnglish?: string;
	referenceUrl?: string;
	referenceLabel?: string;
	pos?: string;
	gender?: string;
	formNote?: string;
	source?: string;
	favorite?: boolean;
	inDeck?: boolean;
	known?: boolean;
}

/** One tappable word. A fresh word (not met before) carries a dotted
 *  underline so the eye knows where the new ground is; a word looked up
 *  keeps a faint mark. The popover opens above or under the word depending on viewport space. */
export function Word({
	token,
	looked,
	open,
	onOpen,
	onClose,
}: {
	token: StoryToken;
	looked: boolean;
	open: boolean;
	onOpen: () => void;
	onClose: () => void;
}) {
	const ref = useRef<HTMLSpanElement>(null);
	const [side, setSide] = useState<"left" | "right">("left");
	const popRef = useRef<HTMLSpanElement>(null);
	const [placeAbove, setPlaceAbove] = useState(false);
	const [isFav, setIsFav] = useState(false);
	const [inDeck, setInDeck] = useState(false);
	const [known, setKnown] = useState(false);
	const [addingToBank, setAddingToBank] = useState(false);
	const [lookupData, setLookupData] = useState<LookupFallback | null>(null);
	const [loadingLookup, setLoadingLookup] = useState(false);
	const [actionError, setActionError] = useState<string | null>(null);
	const [translationMode] = useWordTranslationMode();
	const activeLang = useActiveLanguage();

	useEffect(() => {
		if (!open) return;
		setActionError(null);
		const queryWord = token.text || token.slug || token.lemma;
		if (!queryWord) return;
		let cancelled = false;
		setLoadingLookup(true);
		const wantGt = translationMode !== "dictionary";
		void fetch(`/api/words?lookup=${encodeURIComponent(queryWord)}${wantGt ? "&gt=1" : ""}`)
			.then(async (response) => {
				if (!response.ok) throw new Error("Could not look up this word.");
				return (await response.json()) as LookupFallback;
			})
			.then((data) => {
				if (cancelled) return;
				setLookupData(data);
				if (typeof data?.favorite === "boolean") setIsFav(data.favorite);
				if (typeof data?.inDeck === "boolean") setInDeck(data.inDeck);
				if (typeof data?.known === "boolean") setKnown(data.known);
			})
			.catch(() => {
				if (!cancelled) setActionError("Could not look up this word right now.");
			})
			.finally(() => {
				if (!cancelled) setLoadingLookup(false);
			});
		return () => {
			cancelled = true;
		};
	}, [open, token, translationMode]);

	const langCode = lookupData?.langCode ?? activeLang?.code ?? "sk";
	const langTag = lookupData?.langTag ?? activeLang?.tag ?? "sk-SK";
	const langEnglish = lookupData?.langEnglish ?? activeLang?.english ?? "the language";

	const sameWord = describesToken(token, lookupData);
	const resolvedSlug = token.slug ?? (sameWord ? lookupData?.slug : undefined) ?? token.lemma ?? token.text;
	const resolvedLemma = token.lemma ?? lookupData?.lemma ?? token.text;
	const dictGloss = token.gloss ?? lookupData?.gloss;
	const resolvedGloss =
		translationMode === "google"
			? (lookupData?.googleTranslation ?? dictGloss)
			: (dictGloss ?? lookupData?.googleTranslation);
	const secondaryGoogleGloss =
		translationMode === "hybrid" &&
		lookupData?.googleTranslation &&
		dictGloss &&
		lookupData.googleTranslation.toLocaleLowerCase("en") !== dictGloss.toLocaleLowerCase("en") &&
		!dictGloss.toLocaleLowerCase("en").includes(lookupData.googleTranslation.toLocaleLowerCase("en"))
			? `${translationEngineLabel(lookupData.translatedBy)}: "${lookupData.googleTranslation}"`
			: undefined;
	const resolvedCat = token.cat ?? (sameWord ? lookupData?.pos : undefined);
	const resolvedGender = token.gender ?? (sameWord ? lookupData?.gender : undefined);
	const resolvedFormNote = sameWord ? lookupData?.formNote : undefined;
	const noteParts = splitFormNote(resolvedFormNote, resolvedLemma);

	const toggleFav = async () => {
		if (!resolvedSlug) return;
		const previousFav = isFav;
		setActionError(null);
		setIsFav(!previousFav);
		try {
			const response = await fetch("/api/words/favorite", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ slug: resolvedSlug }),
			});
			if (!response.ok) {
				setIsFav(previousFav);
				setActionError("Could not update favorites. Try again.");
			}
		} catch {
			setIsFav(previousFav);
			setActionError("Could not update favorites. Try again.");
		}
	};

	/** "I know this" (E71): the word counts as known from now on, everywhere the app measures what you know. Press again to undo. */
	const toggleKnown = async () => {
		if (!resolvedSlug) return;
		const next = !known;
		setActionError(null);
		setKnown(next);
		try {
			const response = await fetch("/api/words/known", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ slug: resolvedSlug, known: next }),
			});
			if (!response.ok) {
				setKnown(!next);
				setActionError("Could not update word status. Try again.");
			}
		} catch {
			setKnown(!next);
			setActionError("Could not update word status. Try again.");
		}
	};

	const handleAddToBank = async () => {
		if (!resolvedSlug || addingToBank) return;
		const previousInDeck = inDeck;
		const previousFav = isFav;
		setActionError(null);
		setAddingToBank(true);
		setInDeck(true);
		setIsFav(true);
		try {
			const response = await fetch("/api/words", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({
					slug: resolvedSlug,
					word: token.text,
					gloss: resolvedGloss ?? "",
					favorite: true,
				}),
			});
			if (!response.ok) {
				setInDeck(previousInDeck);
				setIsFav(previousFav);
				setActionError("Could not add to Review. Try again.");
			}
		} catch {
			setInDeck(previousInDeck);
			setIsFav(previousFav);
			setActionError("Could not add to Review. Try again.");
		} finally {
			setAddingToBank(false);
		}
	};

	useEffect(() => {
		if (!open || !ref.current) return;
		const updatePosition = () => {
			if (!ref.current) return;
			const r = ref.current.getBoundingClientRect();
			const column = (
				ref.current.closest("[data-word-column]") ?? ref.current.closest("article")
			)?.getBoundingClientRect();
			if (column) setSide(r.left - column.left > column.width * 0.55 ? "right" : "left");
			setPlaceAbove(r.bottom > window.innerHeight - 250 && r.top > 220);
		};

		updatePosition();
		window.addEventListener("resize", updatePosition);
		window.addEventListener("scroll", updatePosition, true);
		window.visualViewport?.addEventListener("resize", updatePosition);
		window.visualViewport?.addEventListener("scroll", updatePosition);

		return () => {
			window.removeEventListener("resize", updatePosition);
			window.removeEventListener("scroll", updatePosition, true);
			window.visualViewport?.removeEventListener("resize", updatePosition);
			window.visualViewport?.removeEventListener("scroll", updatePosition);
		};
	}, [open]);

	// The card is wider than a phone's margins allow for a word near the middle
	// of the line, so it is nudged inside the screen edges with a CSS translate
	// (the open animation and the anchor word are untouched).
	useLayoutEffect(() => {
		const pop = popRef.current;
		if (!open || !pop) return;
		pop.style.translate = "";
		const anchor = ref.current?.getBoundingClientRect();
		if (!anchor) return;
		// The open animation scales the card, so its size comes from the layout box
		// and its edge from the anchor word: the card hangs off the word's left or right.
		const width = pop.offsetWidth;
		const r = {
			left: side === "left" ? anchor.left : anchor.right - width,
			right: side === "left" ? anchor.left + width : anchor.right,
		};
		const margin = 8;
		const dx =
			r.right > window.innerWidth - margin
				? window.innerWidth - margin - r.right
				: r.left < margin
					? margin - r.left
					: 0;
		if (dx) pop.style.translate = `${dx}px`;
	}, [open, side, placeAbove]);

	const { referenceUrl, referenceLabel, wiktionaryUrl, googleTranslateUrl, deeplUrl, forvoUrl } = wordLinks({
		text: token.text,
		langCode,
		langEnglish,
		referenceSite: activeLang?.referenceSite,
		slug: resolvedSlug,
		lemma: resolvedLemma,
		lookupUrl: lookupData?.referenceUrl,
		lookupLabel: lookupData?.referenceLabel,
	});

	return (
		<span ref={ref} className="relative inline">
			<button
				type="button"
				data-word
				onClick={() => (open ? onClose() : onOpen())}
				aria-expanded={open}
				className={cn(
					"transition-colors hover:text-teal-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-go pointer-coarse:py-2",
					token.fresh && "underline decoration-dotted decoration-xp decoration-2 underline-offset-[5px]",
					looked &&
						!token.fresh &&
						"underline decoration-dotted decoration-foreground/30 decoration-2 underline-offset-[5px]",
					open && "text-teal-2 underline decoration-teal decoration-2 underline-offset-[5px]",
				)}
			>
				{token.text}
			</button>
			{open && (
				<span
					ref={popRef}
					data-word-popover
					role="dialog"
					aria-label={`About ${token.text}`}
					className={cn(
						"lanna-menu-in absolute z-30 block w-max min-w-[15rem] max-w-[22rem] rounded-xl border bg-card p-4 text-left font-prose text-base shadow-raise-hi",
						placeAbove ? "bottom-full mb-2" : "top-full mt-2",
						side === "left" ? "left-0" : "right-0",
						placeAbove
							? side === "left"
								? "origin-bottom-left"
								: "origin-bottom-right"
							: side === "left"
								? "origin-top-left"
								: "origin-top-right",
					)}
					data-testid="word-popover"
				>
					<span className="flex items-start justify-between gap-3">
						<span className="font-ui text-xl leading-7 font-[600] text-foreground" lang={langCode}>
							{token.text}
						</span>
						{/* -mr: the icons' own padding would push their glyphs in from the card's right edge. */}
						<span className="-mr-1.5 flex shrink-0 items-center gap-0.5">
							<button
								type="button"
								onMouseDown={(e) => e.preventDefault()}
								onClick={() => void toggleFav()}
								aria-label={isFav ? "Remove from favorites" : "Add to favorites"}
								title={isFav ? "Remove from favorites" : "Add to favorites"}
								className={cn(
									"rounded-md p-1.5 transition-colors",
									isFav
										? "text-teal-2 hover:bg-teal-wash"
										: "text-muted-foreground hover:bg-accent hover:text-foreground",
								)}
							>
								<StarIcon className={cn("size-4", isFav && "fill-gold")} />
							</button>
							<button
								type="button"
								onMouseDown={(e) => e.preventDefault()}
								onClick={() => void speak(token.text).catch(() => {})}
								aria-label="Play the word"
								className="rounded-md p-1.5 text-muted-foreground hover:bg-accent hover:text-foreground"
							>
								<Volume2Icon className="size-4" strokeWidth={1.6} />
							</button>
						</span>
					</span>
					{(resolvedLemma.toLocaleLowerCase(langTag) !== token.text.toLocaleLowerCase(langTag) || resolvedFormNote) && (
						<span className="block font-ui text-xs text-muted-foreground">
							{noteParts.before}
							<span className="font-semibold text-ink-2" lang={langCode}>
								{resolvedLemma}
							</span>
							{noteParts.after}
						</span>
					)}
					<span className="mt-2 block leading-snug text-foreground">
						{resolvedGloss ? (
							<>
								<span className="block">{resolvedGloss}</span>
								{secondaryGoogleGloss && (
									<span className="mt-0.5 block font-ui text-xs text-muted-foreground">{secondaryGoogleGloss}</span>
								)}
							</>
						) : loadingLookup ? (
							<span className="inline-block h-4 w-32 animate-pulse rounded bg-accent align-middle" />
						) : (
							"No meaning found here. Try a dictionary link below."
						)}
					</span>
					{(resolvedCat || resolvedGender || token.fresh || token.assumed || lookupData?.source === "translated") && (
						<span className="mt-2.5 flex flex-wrap gap-1.5">
							{resolvedCat && <Tag>{wordTypeLabel(resolvedCat)}</Tag>}
							{resolvedGender && <Tag>{resolvedGender.replace("-", " ")}</Tag>}
							{token.fresh && <Tag className="bg-teal-wash text-teal-2">new word</Tag>}
							{token.assumed && <Tag>not studied yet</Tag>}
							{lookupData?.source === "translated" && <Tag className="bg-teal-wash text-teal-2">translated</Tag>}
						</span>
					)}
					<span className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 font-ui text-xs text-muted-foreground">
						{referenceUrl && referenceLabel && (
							<>
								<a
									href={referenceUrl}
									target="_blank"
									rel="noreferrer"
									className="inline-flex items-center gap-1 font-semibold text-ink-2 hover:text-foreground hover:underline"
								>
									{referenceLabel} <ExternalLinkIcon className="size-3" />
								</a>
								<span aria-hidden="true" className="text-ink-4">
									·
								</span>
							</>
						)}
						{/* The language's own reference can already be Wiktionary (Estonian); one link is enough. */}
						{!/wiktionary/i.test(referenceLabel ?? "") && (
							<>
								<a
									href={wiktionaryUrl}
									target="_blank"
									rel="noreferrer"
									className="inline-flex items-center gap-1 hover:text-foreground hover:underline"
								>
									Wiktionary <ExternalLinkIcon className="size-3" />
								</a>
								<span aria-hidden="true" className="text-ink-4">
									·
								</span>
							</>
						)}
						<a
							href={deeplUrl}
							target="_blank"
							rel="noreferrer"
							className="inline-flex items-center gap-1 hover:text-foreground hover:underline"
						>
							DeepL <ExternalLinkIcon className="size-3" />
						</a>
						<span aria-hidden="true" className="text-ink-4">
							·
						</span>
						<a
							href={googleTranslateUrl}
							target="_blank"
							rel="noreferrer"
							className="inline-flex items-center gap-1 hover:text-foreground hover:underline"
						>
							Google Translate <ExternalLinkIcon className="size-3" />
						</a>
						<span aria-hidden="true" className="text-ink-4">
							·
						</span>
						<a
							href={forvoUrl}
							target="_blank"
							rel="noreferrer"
							className="inline-flex items-center gap-1 hover:text-foreground hover:underline"
						>
							Forvo <ExternalLinkIcon className="size-3" />
						</a>
					</span>
					{actionError && (
						<span role="alert" className="mt-2.5 block font-ui text-xs text-miss">
							{actionError}
						</span>
					)}
					<span className="mt-3 flex gap-1.5 border-t border-border pt-3">
						<button
							type="button"
							onMouseDown={(e) => e.preventDefault()}
							onClick={() => void toggleKnown()}
							aria-pressed={known}
							title={known ? "Counted as known. Press to undo." : "Count this word as known from now on"}
							data-testid="word-popover-known"
							className={cn(
								"lanna-press flex h-8 flex-1 items-center justify-center gap-1.5 rounded-sm px-3 font-ui text-[13px] font-[550] transition-colors",
								known ? "bg-teal-wash text-teal-2" : "bg-well text-foreground hover:bg-well-2",
							)}
						>
							<CheckIcon className="size-3.5" />
							{known ? "Known" : "I know this"}
						</button>
						<button
							type="button"
							onMouseDown={(e) => e.preventDefault()}
							onClick={() => void handleAddToBank()}
							disabled={inDeck && isFav}
							data-testid="word-popover-add-bank"
							className={cn(
								"lanna-press flex h-8 flex-1 items-center justify-center gap-1.5 rounded-sm px-3 font-ui text-[13px] font-[550] transition-colors",
								inDeck && isFav ? "bg-teal-wash text-teal-2" : "bg-well text-foreground hover:bg-well-2",
							)}
						>
							{inDeck && isFav ? (
								<>
									<BookmarkCheckIcon className="size-3.5" />
									In Review
								</>
							) : (
								<>
									<PlusIcon className="size-3.5" />
									Add to Review
								</>
							)}
						</button>
					</span>
				</span>
			)}
		</span>
	);
}

export function Tag({ children, className }: { children: React.ReactNode; className?: string }) {
	return (
		<span className={cn("rounded-md bg-well-2 px-1.5 py-0.5 font-ui text-xs font-[550] text-ink-2", className)}>
			{children}
		</span>
	);
}

export function describesToken(token: Pick<StoryToken, "lemma">, lookup: { lemma?: string } | null): boolean {
	if (!token.lemma || !lookup?.lemma) return true;
	const bare = (lemma: string) => lemma.toLocaleLowerCase().replace(/\s+s[ai]$/u, "");
	return bare(token.lemma) === bare(lookup.lemma);
}

export function splitFormNote(formNote: string | undefined, lemma: string): { before: string; after: string } {
	const marker = ` of ${lemma}`;
	const at = formNote?.indexOf(marker) ?? -1;
	if (formNote && at >= 0) {
		return {
			before: formNote.slice(0, at + 4),
			after: formNote.slice(at + marker.length),
		};
	}
	return { before: "from ", after: formNote ? ` · ${formNote}` : "" };
}

const PART_OF_SPEECH_CATEGORIES: Record<string, string> = {
	nouns: "noun",
	verbs: "verb",
	adjectives: "adjective",
	adverbs: "adverb",
};

export function wordTypeLabel(cat: string): string {
	const lower = cat.toLowerCase();
	return PART_OF_SPEECH_CATEGORIES[lower] ?? lower;
}
