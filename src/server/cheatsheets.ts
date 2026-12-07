import { loadLexicon } from "../agent/lexicon.ts";
import { cheatsheetWords, type Cheatsheet } from "../core/cheatsheets.ts";
import { foldDiacritics } from "../core/language.ts";
import { reviewStore } from "../store/review.ts";
import { activeLanguage } from "./active-language.ts";
import { enqueueWords } from "./review.ts";

const CHEATSHEET_REVIEW_BATCH = 30;

interface CheatsheetReviewState {
	inDictionary: number;
	inReview: number;
}

function sheetSlugs(sheet: Cheatsheet): string[] {
	const lexicon = loadLexicon();
	if (!lexicon) return [];
	const tag = activeLanguage().tag;
	const slugs: string[] = [];
	const seen = new Set<string>();
	for (const word of cheatsheetWords(sheet, tag)) {
		const entry = lexicon.byForm.get(word)?.[0] ?? lexicon.byFolded.get(foldDiacritics(word))?.[0];
		if (!entry || seen.has(entry.slug)) continue;
		seen.add(entry.slug);
		slugs.push(entry.slug);
	}
	return slugs;
}

function deckSlugs(): Set<string> {
	return new Set(Object.values(reviewStore.readCards()).map((c) => c.slug));
}

export function cheatsheetReviewState(sheet: Cheatsheet): CheatsheetReviewState {
	const slugs = sheetSlugs(sheet);
	const deck = deckSlugs();
	return { inDictionary: slugs.length, inReview: slugs.filter((s) => deck.has(s)).length };
}

export function cheatsheetToReview(sheet: Cheatsheet, now = new Date()): CheatsheetReviewState & { added: string[] } {
	const deck = deckSlugs();
	const waiting = sheetSlugs(sheet).filter((s) => !deck.has(s));
	const added: string[] = [];
	let cursor = 0;
	while (cursor < waiting.length && added.length < CHEATSHEET_REVIEW_BATCH) {
		const take = waiting.slice(cursor, cursor + CHEATSHEET_REVIEW_BATCH - added.length);
		cursor += take.length;
		added.push(...enqueueWords(take, now));
	}
	return { ...cheatsheetReviewState(sheet), added };
}
