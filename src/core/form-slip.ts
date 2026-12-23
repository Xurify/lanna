import { compareAnswer, foldDiacritics, normalizeAnswer } from "./language.ts";
import { inCyrillic } from "./romanized.ts";
import { entryLemma, type LexiconEntry } from "./review.ts";

export type FormSlip = "base" | "same-word" | "other" | "blank";

export const FORM_SLIPS: readonly FormSlip[] = ["base", "same-word", "other", "blank"];

export const FORM_SLIP_LABEL: Readonly<Record<FormSlip, string>> = {
	base: "dictionary form, no ending",
	"same-word": "wrong ending",
	other: "other word",
	blank: "no answer",
};

const MAX_ENDING = 4;

export function knownForms(entry: Pick<LexiconEntry, "lemma" | "sk" | "forms" | "declension">): string[] {
	const lemma = entryLemma(entry).toLowerCase();
	const all = [...(entry.forms ?? []), ...(entry.declension?.singular ?? []), ...(entry.declension?.plural ?? [])];
	return [...new Set(all.map((f) => f.trim()).filter((f) => f && !/\s/.test(f) && f.toLowerCase() !== lemma))];
}

export function isFormOf(word: string, lemma: string, forms: readonly string[] = [], tag = "sk-SK"): boolean {
	const w = foldDiacritics(normalizeAnswer(word, tag));
	const l = foldDiacritics(normalizeAnswer(lemma, tag));
	if (!w || !l) return false;
	if (w === l) return true;
	if (forms.some((f) => foldDiacritics(normalizeAnswer(f, tag)) === w)) return true;
	const stem = l.slice(0, -1);
	return stem.length >= 3 && w.startsWith(stem) && w.length - stem.length <= MAX_ENDING;
}

interface FormSlipInput {
	answer: string;
	lemma: string;
	given: string;
	forms?: readonly string[];
}

export function formSlip(input: FormSlipInput, tag = "sk-SK"): FormSlip | undefined {
	if (!normalizeAnswer(input.given, tag)) return "blank";
	if (compareAnswer(input.answer, input.given, tag) !== "wrong") return undefined;
	const given = inCyrillic(input.given, tag, [input.lemma, ...(input.forms ?? [])]);
	if (!isFormOf(given, input.lemma, input.forms, tag)) return "other";
	return foldDiacritics(normalizeAnswer(given, tag)) === foldDiacritics(normalizeAnswer(input.lemma, tag))
		? "base"
		: "same-word";
}
