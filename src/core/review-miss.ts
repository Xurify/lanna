import { foldDiacritics, normalizeAnswer } from "./language.ts";
import { caseReferenceFor } from "./grammar-reference.ts";
import { formNameIn } from "./form-name.ts";
import { formContrast, type CaseName, type Declension, type FormMismatch } from "./form-cells.ts";
import { formSlip, type FormSlip } from "./form-slip.ts";
import { shortGloss } from "./lesson.ts";
import { aspectRoles, pairContrastRule } from "./mixups.ts";
import {
	aspectPairOf,
	referenceContrast,
	type AspectPair,
	type ReferenceContrast,
	type ReferenceUnit,
} from "./reference-contrast.ts";
import { entryLemma, exampleText, type LexiconEntry, type LexiconExample } from "./review.ts";

export interface MissExample {
	text: string;
	en: string;
	asks?: boolean;
}

export interface MissWord {
	lemma: string;
	gloss: string;
	isLemma: boolean;
	form?: string;
	alsoMeans?: string;
	hereMeans?: string;
	partOfSpeech?: string;
	herePartOfSpeech?: string;
	rule?: string;
	aspect?: {
		perfective: string;
		imperfective: string;
		chapter: string;
		roles?: { imperfective: string; perfective: string };
	};
	reference?: ReferenceContrast;
	cases?: CaseContrast;
	note?: string;
	notePending?: boolean;
	example?: MissExample;
}

export interface TaggedCase {
	form: string;
	grammarCase: string;
	number?: string;
	question?: string;
	role?: string;
}

export interface CaseContrast {
	lemma: string;
	given: TaggedCase;
	needed?: TaggedCase;
}

export interface MissReason {
	slip: FormSlip;
	lemma: string;
	gloss: string;
	inflects: boolean;
	asks?: boolean;
	other?: MissWord;
	form?: string;
	givenForm?: string;
	mismatch?: FormMismatch;
	cases?: CaseContrast;
	trigger?: string;
	answer?: string;
	given?: string;
}

interface MissInput {
	answer: string;
	lemma: string;
	gloss: string;
	given: string;
	forms?: readonly string[];
	inflects?: boolean;
	asks?: boolean;
	form?: string;
	trigger?: string;
	declension?: Declension;
	neededCase?: CaseName;
	isNoun?: boolean;
	rankedEntriesOfGiven?: readonly MissWord[];
}

const senses = (en: string): string[] =>
	en
		.split(";")
		.map((s) => s.trim())
		.filter(Boolean);
const senseHead = (sense: string) =>
	sense
		.replace(/\([^)]*\)/g, "")
		.replace(/\s+/g, " ")
		.trim()
		.toLowerCase();

const ENTRY_ASPECT = /\((im)?perfective\)\s*$/;

export function sharedMeaning(a: string, b: string): string | undefined {
	const theirs = new Set(senses(b).map(senseHead));
	const sense = senses(a).find((s) => senseHead(s) && theirs.has(senseHead(s)));
	const aspect = a.match(ENTRY_ASPECT)?.[0];
	return sense && aspect && !/perfective/.test(sense) ? `${sense} ${aspect}` : sense;
}

const PART_OF_SPEECH: Readonly<Record<string, string>> = {
	Nouns: "noun",
	Verbs: "verb",
	Adjectives: "adjective",
	Adverbs: "adverb",
};

export function partsOfSpeechIfDifferent(a: string, b: string): [string, string] | undefined {
	const pa = PART_OF_SPEECH[a];
	const pb = PART_OF_SPEECH[b];
	return pa && pb && pa !== pb ? [pa, pb] : undefined;
}

export function startsQuestion(sentence: string, word: string, tag = "sk-SK"): boolean {
	const key = (w: string) => foldDiacritics(normalizeAnswer(w, tag));
	const first = sentence.split(/[^\p{L}]+/u).find(Boolean) ?? "";
	return sentence.trim().endsWith("?") && key(first) === key(word);
}

export function contrastExample(
	examples: readonly Pick<LexiconExample, "text" | "sk" | "en" | "rejected">[],
	word: string,
	tag = "sk-SK",
	meaning?: string,
): MissExample | undefined {
	const key = (w: string) => foldDiacritics(normalizeAnswer(w, tag));
	const target = key(word);
	const usable: MissExample[] = examples
		.filter((e) => !e.rejected && e.en && exampleText(e))
		.map((e) => ({ text: exampleText(e), en: e.en }));
	const hasWord = (e: MissExample) => e.text.split(/[^\p{L}]+/u).some((t) => key(t) === target);
	const pool = usable.some(hasWord) ? usable.filter(hasWord) : usable;
	const senseWords = senses(meaning ?? "").map(senseHead);
	const senseRank = (e: MissExample) => {
		const en = ` ${e.en.toLowerCase().replace(/[^\p{L}\s]+/gu, " ")} `;
		const i = senseWords.findIndex((s) => s && en.includes(` ${s} `));
		return i < 0 ? senseWords.length : i;
	};
	const example = [...pool].sort((a, b) => senseRank(a) - senseRank(b) || a.text.length - b.text.length)[0];
	return example && startsQuestion(example.text, word, tag) ? { ...example, asks: true } : example;
}

const GRAMMAR_NUMBERS = new Set(["singular", "plural"]);

export function caseOfForm(
	entry: Pick<LexiconEntry, "formTags">,
	form: string,
	language: string,
	tag = "sk-SK",
): TaggedCase | undefined {
	const key = (w: string) => normalizeAnswer(w, tag);
	const typed = key(form);
	if (!typed) return undefined;
	const cells = Object.entries(entry.formTags ?? {})
		.filter(([tagged]) => key(tagged) === typed)
		.flatMap(([, tags]) => tags)
		.map((cell) => {
			const words = cell.split(/\s+/);
			return {
				grammarCase: words.find((w) => caseReferenceFor(language, w)),
				number: words.find((w) => GRAMMAR_NUMBERS.has(w)),
			};
		});
	const grammarCases = new Set(cells.map((c) => c.grammarCase));
	const [grammarCase] = grammarCases;
	if (grammarCases.size !== 1 || !grammarCase) return undefined;
	const numbers = new Set(cells.map((c) => c.number));
	const [number] = numbers;
	const reference = caseReferenceFor(language, grammarCase);
	return {
		form,
		grammarCase,
		...(numbers.size === 1 && number ? { number } : {}),
		...(reference ? { question: reference.question, role: reference.role } : {}),
	};
}

export function caseContrast(
	entry: Pick<LexiconEntry, "lemma" | "sk" | "formTags">,
	given: string,
	answer: string | undefined,
	language: string,
	tag = "sk-SK",
): CaseContrast | undefined {
	const givenCase = caseOfForm(entry, given, language, tag);
	if (!givenCase) return undefined;
	const neededCase = answer ? caseOfForm(entry, answer, language, tag) : undefined;
	const differs =
		neededCase && (neededCase.grammarCase !== givenCase.grammarCase || neededCase.number !== givenCase.number);
	return { lemma: entryLemma(entry), given: givenCase, ...(differs ? { needed: neededCase } : {}) };
}

export function missWordOf(
	card: { slug: string; lemma: string; entry?: Pick<LexiconEntry, "en" | "cat"> },
	other: LexiconEntry,
	opts: {
		typed: string;
		answer?: string;
		isLemma: boolean;
		language: string;
		note?: string;
		noteCanBeWritten?: boolean;
		reference?: {
			units: readonly ReferenceUnit[];
			aspectPairs: ReadonlyArray<AspectPair & { chapter: string }>;
		} | null;
	},
	tag = "sk-SK",
): MissWord {
	const otherLemma = entryLemma(other);
	const alsoMeans = card.entry ? sharedMeaning(other.en, card.entry.en) : undefined;
	const hereMeans = card.entry ? sharedMeaning(card.entry.en, other.en) : undefined;
	const pos = card.entry ? partsOfSpeechIfDifferent(other.cat, card.entry.cat) : undefined;
	const rule = pairContrastRule(
		opts.language,
		{ slug: card.slug, lemma: card.lemma },
		{ slug: other.slug, lemma: otherLemma },
	);
	const pair =
		!rule && opts.reference ? aspectPairOf(opts.reference.aspectPairs, card.lemma, otherLemma, tag) : undefined;
	const roles = pair ? aspectRoles(opts.language) : undefined;
	const aspect = pair && {
		perfective: pair.perfective,
		imperfective: pair.imperfective,
		chapter: pair.chapter,
		...(roles ? { roles } : {}),
	};
	const reference =
		!rule && !aspect && opts.reference
			? referenceContrast(opts.reference.units, card.lemma, otherLemma, tag)
			: undefined;
	const cases =
		!rule && !aspect && !reference && !opts.isLemma
			? caseContrast(other, opts.typed, opts.answer, opts.language, tag)
			: undefined;
	const example = contrastExample(other.examples, opts.typed, tag, other.en);
	const form = opts.isLemma || cases ? undefined : formNameIn(other, opts.typed, opts.language, tag);
	const word: MissWord = {
		lemma: otherLemma,
		gloss: shortGloss(other.en),
		isLemma: opts.isLemma,
		...(form ? { form } : {}),
		...(alsoMeans ? { alsoMeans } : {}),
		...(hereMeans ? { hereMeans } : {}),
		...(pos ? { partOfSpeech: pos[0], herePartOfSpeech: pos[1] } : {}),
		...(rule ? { rule } : {}),
		...(aspect ? { aspect } : {}),
		...(reference ? { reference } : {}),
		...(cases ? { cases } : {}),
		...(example ? { example } : {}),
	};
	if (!wantsAiNote(word)) return word;
	if (opts.note) return { ...word, note: opts.note };
	return opts.noteCanBeWritten ? { ...word, notePending: true } : word;
}

export function wantsAiNote(word: MissWord): boolean {
	const source = contrastSource(word, false);
	return Boolean(word.alsoMeans) && (source === "example" || source === "question" || source === "none");
}

export type ContrastSource =
	| "rule"
	| "aspect pair"
	| "reference"
	| "case"
	| "ai note"
	| "part of speech"
	| "meaning note"
	| "question"
	| "example"
	| "none";

export function contrastSource(word: MissWord, cardAsks: boolean): ContrastSource {
	if (word.rule) return "rule";
	if (word.aspect) return "aspect pair";
	if (word.reference) return "reference";
	if (word.cases?.needed) return "case";
	if (word.note) return "ai note";
	if (word.partOfSpeech) return "part of speech";
	if (
		word.alsoMeans &&
		word.hereMeans &&
		word.alsoMeans !== word.hereMeans &&
		/\(/.test(word.alsoMeans + word.hereMeans)
	)
		return "meaning note";
	if (word.example && Boolean(word.example.asks) !== cardAsks) return "question";
	return word.example ? "example" : "none";
}

export function missReason(input: MissInput, tag = "sk-SK"): MissReason | undefined {
	const formSlipOfGiven = formSlip(
		{ answer: input.answer, lemma: input.lemma, given: input.given, forms: input.forms },
		tag,
	);
	if (!formSlipOfGiven) return undefined;
	const inflects = input.inflects ?? true;
	const slip = !inflects && formSlipOfGiven === "same-word" ? "other" : formSlipOfGiven;
	const key = (w: string) => foldDiacritics(normalizeAnswer(w, tag));
	const given = key(input.given);
	const givenIsOwnForm = [input.lemma, ...(input.forms ?? [])].some((f) => key(f) === given);
	const anotherWord =
		slip !== "blank" && !givenIsOwnForm
			? input.rankedEntriesOfGiven?.find((o) => key(o.lemma) !== key(input.lemma))
			: undefined;
	const finalSlip = anotherWord ? "other" : slip;
	const { givenForm, mismatch } =
		finalSlip === "same-word"
			? formContrast(
					{
						given: input.given,
						answer: input.answer,
						lemma: input.lemma,
						neededCase: input.neededCase,
						isNoun: input.isNoun,
						declension: input.declension,
						forms: input.forms,
					},
					tag,
				)
			: {};
	return {
		slip: finalSlip,
		lemma: input.lemma,
		gloss: input.gloss,
		inflects,
		...(input.asks ? { asks: true } : {}),
		...(anotherWord ? { other: anotherWord } : {}),
		...(input.form ? { form: input.form } : {}),
		...(input.trigger ? { trigger: input.trigger } : {}),
		...(givenForm ? { givenForm } : {}),
		...(mismatch ? { mismatch } : {}),
	};
}
