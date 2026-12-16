import { loadLexicon } from "../agent/lexicon.ts";
import { activeLanguage } from "./active-language.ts";
import { activeCourse } from "../core/course.ts";
import { referenceLink } from "../core/language.ts";
import { entryLemma, exampleText, type LexiconEntry } from "../core/review.ts";
import {
	buildDeclensionTable,
	buildLexiconPronounReference,
	pronounReferenceFor,
	type GrammarLookupItem,
	type PronounReference,
} from "../core/grammar-reference.ts";
import { compareMatches, matchWord, type WordSearchMatch } from "../core/word-search.ts";

export type { GrammarLookupItem };

const FEATURED_BY_LANGUAGE: Readonly<Record<string, readonly string[]>> = {
	slovak: ["žena", "dom", "mesto", "ulica", "učiteľ", "jazyk"],
	russian: ["книга", "дом", "окно", "брат", "время", "город"],
	estonian: ["maja", "tuba", "raamat", "laps", "linn", "vesi"],
};

function toLookupItem(entry: LexiconEntry, match?: WordSearchMatch): GrammarLookupItem {
	const language = activeLanguage();
	const course = activeCourse();
	const lemma = entryLemma(entry);
	const site = language.referenceSite;
	const referenceUrl = site ? referenceLink(site, { slug: entry.slug, lemma, query: lemma }) : undefined;
	return {
		slug: entry.slug,
		lemma,
		gloss: entry.en,
		pos: entry.pos,
		gender: entry.gender,
		rank: entry.rank,
		match,
		table: buildDeclensionTable(entry, { languageId: language.id, course }),
		examples: (entry.examples ?? []).slice(0, 3).map((example) => ({
			text: exampleText(example),
			en: example.en,
		})),
		referenceUrl,
		referenceLabel: site?.label,
	};
}

export function activePronounReference(): PronounReference | null {
	const language = activeLanguage();
	const curated = pronounReferenceFor(language.id);
	if (curated) return curated;
	const lexicon = loadLexicon();
	if (!lexicon) return null;
	return buildLexiconPronounReference(language.id, language.code, lexicon.entries, activeCourse());
}

export function lookupGrammarWords(options: { query?: string; slug?: string; limit?: number }): {
	items: GrammarLookupItem[];
	total: number;
} {
	const lexicon = loadLexicon();
	if (!lexicon) return { items: [], total: 0 };

	const slug = options.slug?.trim();
	if (slug) {
		const exact = lexicon.bySlug.get(slug);
		if (exact) return { items: [toLookupItem(exact)], total: 1 };
	}

	const query = options.query?.trim() ?? "";
	const limit = Math.min(20, Math.max(1, options.limit ?? 12));

	if (!query) {
		const language = activeLanguage();
		const featuredNames = FEATURED_BY_LANGUAGE[language.id] ?? [];
		const picked: LexiconEntry[] = [];
		const seen = new Set<string>();
		const pushEntry = (entry: LexiconEntry | undefined) => {
			if (!entry || seen.has(entry.slug) || picked.length >= 6) return;
			seen.add(entry.slug);
			picked.push(entry);
		};

		for (const candidate of featuredNames) {
			pushEntry(lexicon.entries.find((entry) => entryLemma(entry) === candidate));
		}

		const nouns = lexicon.entries
			.filter((entry) => entry.cat === "Nouns" || entry.pos === "noun")
			.sort((left, right) => (left.rank ?? 99999) - (right.rank ?? 99999));

		for (const entry of nouns) {
			if ((entry.formTags && Object.keys(entry.formTags).length > 0) || (entry.forms?.length ?? 0) > 0) {
				pushEntry(entry);
			}
		}
		for (const entry of nouns) pushEntry(entry);
		for (const entry of lexicon.entries) pushEntry(entry);

		return {
			items: picked.map((entry) => toLookupItem(entry)),
			total: picked.length,
		};
	}

	const matches: Array<{ entry: LexiconEntry; match: WordSearchMatch; rank?: number }> = [];
	for (const entry of lexicon.entries) {
		const matched = matchWord(query, {
			lemma: entryLemma(entry),
			gloss: entry.en,
			forms: entry.forms,
		});
		if (matched) matches.push({ entry, match: matched, rank: entry.rank });
	}
	matches.sort(compareMatches);

	return {
		items: matches.slice(0, limit).map(({ entry, match }) => toLookupItem(entry, match)),
		total: matches.length,
	};
}
