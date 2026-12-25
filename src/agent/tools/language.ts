import { Type } from "typebox";
import type { AgentTool } from "@earendil-works/pi-agent-core";
import { checkNote, checkText } from "../../core/language-check.ts";
import { bankLanguageName } from "../../core/explanation-bank.ts";
import { referenceBlocks, searchReference } from "../../core/reference-search.ts";
import { activeProfile } from "../../../config.ts";
import { defineTool } from "../define-tool.ts";
import { referenceChapters } from "../language-reference.ts";
import { formatEntry, loadLexicon, lookupWord, slovakLookup } from "../lexicon.ts";

export interface ReviewSeam {
	enqueue(slugs: string[]): string[];
	digest(): string;
}

const MATCHED_BY = {
	exact: "exact match",
	folded: "matched only without its accents: check the spelling",
	english: "matched by its English meaning",
} as const;

function lookupWordTool(language: string): AgentTool<any> {
	return defineTool({
		name: "lookup_word",
		description:
			"Look a word up in the dictionary: lemma, meaning, gender, frequency rank, checked forms and example sentences. Use it before you state a form, gender or conjugation you are not certain of, and before you mark a learner's form wrong. Returns up to five entries.",
		parameters: Type.Object({
			word: Type.String({
				minLength: 1,
				description: "A word in any form. A missing accent and an English meaning also match.",
			}),
		}),
		inOrder: true,
		run: ({ word }) => {
			const result = lookupWord(word);
			if (result.match === "none")
				return `The dictionary has no entry for "${word}". It is not complete, so the word may still exist in ${language}: check language_reference or research before you say whether it does or teach a form of it.`;
			return [
				`"${word}": ${MATCHED_BY[result.match]}. The slug is in brackets.`,
				...result.entries.map((entry) => `[${entry.slug}] ${formatEntry(entry)}`),
			].join("\n\n");
		},
	});
}

const CHECKED_RULES = {
	slovak: `Check Slovak against the rules a program can verify for certain: so/zo/ku/vo before the sounds that need them, bezo/odo/predo/so before mňa and mnou and ku/vo before mne, ma/ťa (not mi/ti) after baví, zaujíma, mrzí, dvoje/troje with plural-only nouns like dvere, "nie je", no Czech letters, budem with a perfective infinitive or "budem ísť", Czech "jedná sa o", a plural past form beside sme (čítali sme), dva/dve/dvaja against the noun's gender, hrdina-type masculine animates taking -om not -ou (kolegom), no caron on d/t/n/l before e/i/í (tretej), and clitic order. Also says when a sentence is a curated dictionary example, which is correct Slovak.`,
	russian:
		"Check Russian against the rules a program can verify for certain: жи/ши, ча/ща, чу/щу and и (not ы) after г, к, х; no Latin look-alike letter inside a Cyrillic word; -ся after a consonant and -сь after a vowel; -ться for the infinitive after хочу, могу, надо, буду and -тся after он, она, мне; со мной, ко мне, обо мне, во вторник, об этом; the case a preposition takes with a pronoun (у меня, с ним, к нему) and н- on him, her and them after a preposition; живу в Москве (prepositional, not accusative); на улице, на остановке; к маме (dative); у мамы, с мамой; вижу брата, вижу маму; мой брат, моя мама; не знаю written apart; потому что and чтобы; no perfective infinitive after буду or начал.",
	estonian:
		"Check Estonian against the rules a program can verify for certain: no Cyrillic look-alike letter inside a word; the bare verb after ei (ei tule, ei ole) and ära; a partitive object under negation (ma ei osta raamatut, mul ei ole autot); the da-infinitive after tahtma, võima, oskama, saama, meeldima and the ma-infinitive after hakkama and pidama; mulle meeldib; the verb ending that matches ma, sa, me, te, nad; mina olen (not mina on); elan Tallinnas but lähen Tallinnasse and lähen koju; the genitive before a postposition (laua peal, minu juures); and mind, sind, neid as the object of ootama, aitama, armastama.",
} as const;

type CheckedLanguage = keyof typeof CHECKED_RULES;

function hasChecker(profile: string): profile is CheckedLanguage {
	return Object.hasOwn(CHECKED_RULES, profile);
}

function checkTextTool(profile: CheckedLanguage): AgentTool<any> {
	return defineTool({
		name: "check_text",
		description: `${CHECKED_RULES[profile]} Run it before you mark a learner's sentence wrong and before you give a correction. A clean result does not prove a sentence right.`,
		parameters: Type.Object({
			text: Type.String({
				minLength: 1,
				maxLength: 2000,
				description: "The learner's sentence, or a correction you are about to give.",
			}),
		}),
		inOrder: true,
		run: ({ text }) => {
			const check = checkText(profile, text, profile === "slovak" ? (slovakLookup() ?? undefined) : undefined);
			return (
				(check && checkNote(check)) ??
				"[Checker: none of the certain rules is broken. That does not prove the text right; use lookup_word for forms.]"
			);
		},
	});
}

const blocksByLanguage = new Map<string, ReturnType<typeof referenceBlocks>>();

function blocksOf(profile: string) {
	let blocks = blocksByLanguage.get(profile);
	if (!blocks) {
		blocks = referenceBlocks(Object.fromEntries(referenceChapters(profile).map(({ id, markdown }) => [id, markdown])));
		blocksByLanguage.set(profile, blocks);
	}
	return blocks;
}

function whenTheReferenceIsSilent(profile: string): string {
	return `Explain from the passage whose heading names your point; a passage about another case or form does not answer it. If none does, search again with other words or read its chapter with \`chapter\`. Still nothing: give examples and say you are not certain of the reason, but never claim there is no rule. A rule of another language is not a rule of ${bankLanguageName(profile)} until a passage says so.`;
}

export function findReferencePassages(query: string, profile: string = activeProfile()): string | null {
	const found = searchReference(blocksOf(profile), query);
	if (found.length === 0) return null;
	return [
		`Passages from the ${bankLanguageName(profile)} reference for "${query}":`,
		...found.map((passage) => `[${passage.chapter} · ${passage.heading}]\n${passage.text}`),
		whenTheReferenceIsSilent(profile),
	].join("\n\n");
}

export function referencePassages(query: string, profile: string = activeProfile()): string {
	return (
		findReferencePassages(query, profile) ??
		`Nothing in the ${bankLanguageName(profile)} reference matches "${query}". ${whenTheReferenceIsSilent(profile)}`
	);
}

function languageReferenceTool(profile: string): AgentTool<any> {
	const chapters = referenceChapters(profile);
	const language = bankLanguageName(profile);
	return defineTool({
		name: "language_reference",
		description: `Search the ${language} reference: rules with checked examples. Pass \`query\` with the point you are about to explain to get the passages that state it. Do this before you give a reason for a form or state a rule you are not certain of. Pass \`chapter\` only to read a whole chapter.`,
		parameters: Type.Object({
			query: Type.Optional(
				Type.String({
					minLength: 2,
					description: `The point in a few words, with the ${language} forms. Searches every chapter.`,
				}),
			),
			chapter: Type.Optional(
				Type.Union(
					chapters.map(({ id }) => Type.Literal(id)),
					{
						description: `A whole chapter, when the passages are not enough: ${chapters.map(({ id, title }) => `${id} (${title})`).join("; ")}.`,
					},
				),
			),
		}),
		inOrder: true,
		run: ({ query, chapter }) => {
			if (query) return referencePassages(query, profile);
			const whole = chapters.find(({ id }) => id === chapter);
			return whole?.markdown ?? "Pass `query` with the point you are explaining.";
		},
	});
}

function addToReviewTool(review: ReviewSeam): AgentTool<any> {
	return defineTool({
		name: "add_to_review",
		description:
			"Add words this chat taught to the learner's review deck, so they come back before they are forgotten. A word the dictionary lacks is named back to you, not added.",
		parameters: Type.Object({
			words: Type.Array(Type.String({ minLength: 1 }), {
				minItems: 1,
				maxItems: 20,
				description: "Dictionary forms with their accents, or slugs from lookup_word.",
			}),
		}),
		run: ({ words }) => {
			const bySlug = loadLexicon()?.bySlug;
			const known: string[] = [];
			const unknown: string[] = [];
			for (const word of words) {
				const found = lookupWord(word);
				const entry = bySlug?.get(word) ?? (found.match === "exact" ? found.entries[0] : undefined);
				if (entry) known.push(entry.slug);
				else unknown.push(word);
			}
			const added = review.enqueue(known);
			const skipped = known.filter((slug) => !added.includes(slug));
			return [
				added.length ? `Added to review: ${added.join(", ")}.` : "Nothing new was added.",
				skipped.length ? `Already in the deck, or without a sentence to practice: ${skipped.join(", ")}.` : null,
				unknown.length ? `Not in the dictionary: ${unknown.join(", ")}.` : null,
			]
				.filter((line) => line !== null)
				.join(" ");
		},
	});
}

function reviewStatusTool(review: ReviewSeam): AgentTool<any> {
	return defineTool({
		name: "review_status",
		description:
			"The learner's review deck: how many words, how many are stable or due, and which ones they keep missing. Read it when you choose words to practice.",
		parameters: Type.Object({}),
		run: () => review.digest(),
	});
}

export function languageTools(review?: ReviewSeam): AgentTool<any>[] {
	const profile = activeProfile();
	return [
		...(loadLexicon() ? [lookupWordTool(bankLanguageName(profile))] : []),
		...(hasChecker(profile) ? [checkTextTool(profile)] : []),
		...(referenceChapters(profile).length > 0 ? [languageReferenceTool(profile)] : []),
		...(review ? [addToReviewTool(review), reviewStatusTool(review)] : []),
	];
}
