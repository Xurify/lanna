import pairsJson from "../../curriculum/slovak/pairs.json";
import { entryLemma, exampleText, type LexiconEntry } from "./review.ts";
import { LANGUAGE_IDS, type LanguageId } from "./language.ts";

export interface PairDef {
	id: string;
	a: string;
	b: string;
	rule: string;
	bridge: string;
	chapter: string;
}

const PAIRS_BY_LANGUAGE: Partial<Record<LanguageId, PairDef[]>> = {
	slovak: (pairsJson as { pairs: PairDef[] }).pairs,
};

export function getPairsForLanguage(lang: string = "slovak"): PairDef[] {
	const known = LANGUAGE_IDS.find((id) => id === lang);
	return known ? (PAIRS_BY_LANGUAGE[known] ?? []) : [];
}

export const PAIRS: PairDef[] = (pairsJson as { pairs: PairDef[] }).pairs;

const EXCLUDED: ReadonlyArray<{ slug: string; sk: string; why: string }> =
	(pairsJson as { excluded?: Array<{ slug: string; sk: string; why: string }> }).excluded ?? [];

export const MIN_PAIR_SENTENCES = 3;

export interface PairSentence {
	entry: LexiconEntry;
	index: number;
	member: "a" | "b";
	form: string;
	at: number;
}

export function formsOfEntry(entry: LexiconEntry, tag = "sk-SK"): string[] {
	const out = new Set<string>();
	const lemma = entryLemma(entry);
	for (const form of [
		lemma,
		...(entry.forms ?? []),
		...(entry.declension?.singular ?? []),
		...(entry.declension?.plural ?? []),
	]) {
		if (form) out.add(form.toLocaleLowerCase(tag));
	}
	for (const example of entry.examples) {
		if (example.cloze && !example.rejected) out.add(example.cloze.answer.toLocaleLowerCase(tag));
	}
	return [...out].filter(Boolean);
}

function formRegex(forms: readonly string[]): RegExp {
	const escaped = [...new Set(forms)]
		.map((form) => form.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
		.sort((a, b) => b.length - a.length);
	return new RegExp(`(?<![\\p{L}])(${escaped.join("|")})(?![\\p{L}])`, "iu");
}

const byLemma = (entries: readonly LexiconEntry[], lemma: string) =>
	entries.find((entry) => entryLemma(entry) === lemma || entry.sk === lemma);

export function pairSentences(entries: readonly LexiconEntry[], pair: PairDef): PairSentence[] {
	const entryA = byLemma(entries, pair.a);
	const entryB = byLemma(entries, pair.b);
	if (!entryA || !entryB) return [];
	return twinSentences(entryA, entryB);
}

export function twinSentences(entryA: LexiconEntry, entryB: LexiconEntry): PairSentence[] {
	const regexA = formRegex(formsOfEntry(entryA));
	const regexB = formRegex(formsOfEntry(entryB));
	const out: PairSentence[] = [];
	for (const [entry, , otherRegex, member] of [
		[entryA, regexA, regexB, "a"],
		[entryB, regexB, regexA, "b"],
	] as const) {
		entry.examples.forEach((example, index) => {
			if (!example.cloze || example.rejected) return;
			if (otherRegex.test(exampleText(example))) return;
			if (EXCLUDED.some((x) => x.slug === entry.slug && x.sk === exampleText(example))) return;
			out.push({ entry, index, member, form: example.cloze.answer, at: example.cloze.at });
		});
	}
	return out;
}

export function pairsWithSentences(
	entries: readonly LexiconEntry[],
	pairs: readonly PairDef[] = PAIRS,
): Array<{ pair: PairDef; sentences: PairSentence[] }> {
	const out: Array<{ pair: PairDef; sentences: PairSentence[] }> = [];
	for (const pair of pairs) {
		const sentences = pairSentences(entries, pair);
		if (sentences.length >= MIN_PAIR_SENTENCES) out.push({ pair, sentences });
	}
	return out;
}

export function chapterPairs(chapterId: string, pairs: readonly PairDef[] = PAIRS): PairDef[] {
	return pairs.filter((p) => p.chapter === chapterId);
}

export function pairMembers(entries: readonly LexiconEntry[], pair: PairDef): [LexiconEntry, LexiconEntry] | null {
	const ea = byLemma(entries, pair.a);
	const eb = byLemma(entries, pair.b);
	return ea && eb ? [ea, eb] : null;
}
