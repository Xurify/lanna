import * as fs from "node:fs";
import * as path from "node:path";
import { Type } from "typebox";
import type { AgentTool } from "@earendil-works/pi-agent-core";
import { activeProfile } from "../../../config.ts";
import { checkNote, checkText } from "../../core/language-check.ts";
import { referenceBlocks, searchReference } from "../../core/reference-search.ts";
import { serverExecute } from "../tool-execute.ts";
import { referenceDir } from "../language-reference.ts";
import { formatEntry, loadLexicon, lookupWord, slovakLookup } from "../lexicon.ts";

/**
 * The language tools — composed into all three agents
 * (prober, teacher, practice):
 *
 * - lookup_word: the bundled dictionary (agent/lexicon.ts) as ground truth
 *   for forms, gender and examples. Always present when the active profile
 *   has a lexicon.
 * - check_russian / check_estonian (in those courses): the same certain-rule
 *   checker for Russian (core/russian-check.ts) and Estonian
 *   (core/estonian-check.ts).
 * - check_slovak / slovak_reference (Slovak only): the rules a program can
 *   check for certain (core/slovak-check.ts), and the slovak-language skill's
 *   chapters (docs/research/slovak-accuracy-eval.md says why).
 * - add_to_review / review_status: the spaced-review deck, through a seam
 *   the composition root injects (the agent layer never imports the
 *   store). Absent seam (tests) = absent tools.
 */

export interface ReviewSeam {
	/** Queue words by lexicon slug; returns the slugs actually added. */
	enqueue(slugs: string[]): string[];
	digest(): string;
}

const lookupInput = Type.Object({
	word: Type.String({
		minLength: 1,
		description: "A word in any form (inflected forms, missing diacritics and English glosses also match).",
	}),
});

const lookupWordTool: AgentTool<typeof lookupInput> = {
	name: "lookup_word",
	label: "lookup_word",
	description:
		"Look a word up in the bundled dictionary: lemma, English gloss, gender, frequency rank, checked declension or verified forms when available, and example sentences. Use it before asserting an inflected form, gender or conjugation you are not certain of, and before marking a learner's form wrong. Returns up to five entries; says plainly when nothing matches.",
	parameters: lookupInput,
	executionMode: "sequential",
	execute: serverExecute("lookup_word", lookupInput, async ({ word }) => {
		const result = lookupWord(word);
		if (result.match === "none")
			return `No dictionary entry matches "${word}" in the bundled ~7,000-lemma lexicon. This does not mean "${word}" is absent from Slovak; check slovak_reference (for Czech/English false friends or grammar notes) or research before claiming whether it exists or presenting a form as certain.`;
		const how =
			result.match === "exact"
				? "exact match"
				: result.match === "folded"
					? "matched only after ignoring diacritics — check the spelling"
					: "matched an English gloss";
		return [
			`${result.entries.length} entr${result.entries.length === 1 ? "y" : "ies"} for "${word}" (${how}). Slug in brackets.`,
			...result.entries.map((e) => `[${e.slug}] ${formatEntry(e)}`),
		].join("\n\n");
	}),
};

function checkInputFor(language: string) {
	return Type.Object({
		text: Type.String({
			minLength: 1,
			maxLength: 2000,
			description: `${language} text: the learner's sentence, or a correction you are about to give.`,
		}),
	});
}

const CHECK_DESCRIPTIONS = {
	slovak: `Check Slovak against the rules a program can verify for certain: so/zo/ku/vo before the sounds that need them, bezo/odo/predo/so before mňa and mnou and ku/vo before mne, ma/ťa (not mi/ti) after baví, zaujíma, mrzí, dvoje/troje with plural-only nouns like dvere, "nie je", no Czech letters, budem with a perfective infinitive or "budem ísť", Czech "jedná sa o", a plural past form beside sme (čítali sme), dva/dve/dvaja against the noun's gender, hrdina-type masculine animates taking -om not -ou (kolegom), no caron on d/t/n/l before e/i/í (tretej), and clitic order. Also says when a sentence is a curated dictionary example, which is correct Slovak. Run it before you mark a learner's sentence wrong and before you give a correction. A clean result does not prove a sentence right.`,
	russian:
		"Check Russian against the rules a program can verify for certain: жи/ши, ча/ща, чу/щу and и (not ы) after г, к, х; no Latin look-alike letter inside a Cyrillic word; -ся after a consonant and -сь after a vowel; -ться for the infinitive after хочу, могу, надо, буду and -тся after он, она, мне; со мной, ко мне, обо мне, во вторник, об этом; the case a preposition takes with a pronoun (у меня, с ним, к нему) and н- on him, her and them after a preposition; живу в Москве (prepositional, not accusative); на улице, на остановке; к маме (dative); у мамы, с мамой; вижу брата, вижу маму; мой брат, моя мама; не знаю written apart; потому что and чтобы; no perfective infinitive after буду or начал. Run it before you mark a learner's sentence wrong and before you give a correction. A clean result does not prove a sentence right.",
	estonian:
		"Check Estonian against the rules a program can verify for certain: no Cyrillic look-alike letter inside a word; the bare verb after ei (ei tule, ei ole) and ära; a partitive object under negation (ma ei osta raamatut, mul ei ole autot); the da-infinitive after tahtma, võima, oskama, saama, meeldima and the ma-infinitive after hakkama and pidama; mulle meeldib; the verb ending that matches ma, sa, me, te, nad; mina olen (not mina on); elan Tallinnas but lähen Tallinnasse and lähen koju; the genitive before a postposition (laua peal, minu juures); and mind, sind, neid as the object of ootama, aitama, armastama. Run it before you mark a learner's sentence wrong and before you give a correction. A clean result does not prove a sentence right.",
} as const;

function checkTool(language: keyof typeof CHECK_DESCRIPTIONS): AgentTool<ReturnType<typeof checkInputFor>> {
	const name = `check_${language}`;
	const input = checkInputFor(language[0]!.toUpperCase() + language.slice(1));
	return {
		name,
		label: name,
		description: CHECK_DESCRIPTIONS[language],
		parameters: input,
		executionMode: "sequential",
		execute: serverExecute(name, input, async ({ text }) => {
			const check = checkText(language, text, language === "slovak" ? (slovakLookup() ?? undefined) : undefined);
			return (
				(check && checkNote(check)) ??
				"[Checker: none of the certain rules is broken. That does not prove the text right; use lookup_word for forms.]"
			);
		}),
	};
}

/** The slovak-language skill's references (.claude/skills/slovak-language, from slovak.wiki). */
const REFERENCE_DIR = referenceDir("slovak")!;

const REFERENCES: Record<string, string> = {
	"grammar-core": "cases, agreement, verbs, aspect, prepositions: the overview",
	nouns: "noun paradigms, plurals, genitive plural, names, place names",
	"adjectives-pronouns-numerals": "adjectives, pronouns, numbers with nouns (dva/dve/dvaja, 2–4 vs 5+)",
	"verb-forms": "conjugation, irregular verbs, past, future, imperative",
	"aspect-and-motion": "aspect pairs, motion verbs, kde/kam/odkiaľ",
	"valency-and-prepositions": "which case a verb or preposition takes",
	"syntax-and-style": "clitic position, negation, word order",
	"discourse-and-verb-precision":
		"particles, connectives and clause types (napriek tomu, že; bez toho, aby), sa vs si, possession, prefix families",
	"advanced-forms-and-usage":
		"všetok, passive, participles, verbal nouns, impersonal predicates (prší, niet, treba), diminutives, numerals beyond counting, dates",
	"orthography-and-punctuation": "i/y after consonants, so/zo/ku/vo, capitals, commas, quotes",
	"phonology-and-orthography": "sounds, stress, vowel length, the rhythmic law (why krásny and not krásný)",
	"lexical-choice-and-interference": "English and Czech traps, false friends",
	"spoken-slovak-and-variation": "colloquial speech, register, greetings, idioms",
	"foundations-and-core-communication": "beginner patterns with examples",
};

const referenceInput = Type.Object({
	query: Type.Optional(
		Type.String({
			minLength: 2,
			description:
				'The point you are about to explain, in a few words with the Slovak forms: "locative v parku v dome", "dva dvaja with animals". Searches every chapter.',
		}),
	),
	topic: Type.Optional(
		Type.Union(
			Object.keys(REFERENCES).map((k) => Type.Literal(k)),
			{
				description: `A whole chapter, when you need more than the passages: ${Object.entries(REFERENCES)
					.map(([k, v]) => `${k} (${v})`)
					.join("; ")}.`,
			},
		),
	),
});

const EXCLUDED_FROM_SEARCH = new Set(["slovak-wiki-authoring", "practice-and-progression"]);

let blocks: ReturnType<typeof referenceBlocks> | null = null;
function allBlocks() {
	blocks ??= referenceBlocks(
		Object.fromEntries(
			fs
				.readdirSync(REFERENCE_DIR)
				.filter((file) => file.endsWith(".md") && !EXCLUDED_FROM_SEARCH.has(file.replace(/\.md$/u, "")))
				.map((file) => [file.replace(/\.md$/u, ""), fs.readFileSync(path.join(REFERENCE_DIR, file), "utf-8")]),
		),
	);
	return blocks;
}

export const NOT_IN_REFERENCE =
	"Explain from the passage whose heading names your point; a passage about another case or form does not answer it. If none does, search again with other words or read its chapter with `topic`. Still nothing: give examples and say you are not certain of the reason, but never claim there is no rule. A rule of Russian or Czech is not a Slovak rule until a passage says so.";

export function referencePassagesIfFound(query: string): string | null {
	const found = searchReference(allBlocks(), query);
	if (found.length === 0) return null;
	return [
		`Passages from the Slovak reference for "${query}":`,
		...found.map((passage) => `[${passage.chapter} · ${passage.heading}]\n${passage.text}`),
		NOT_IN_REFERENCE,
	].join("\n\n");
}

export function referencePassages(query: string): string {
	return referencePassagesIfFound(query) ?? `Nothing in the Slovak reference matches "${query}". ${NOT_IN_REFERENCE}`;
}

const slovakReferenceTool: AgentTool<typeof referenceInput> = {
	name: "slovak_reference",
	label: "slovak_reference",
	description:
		"Search the Slovak reference (the slovak-language skill: rules with checked examples). Pass `query` with the point you are about to explain to get the passages that state it, from every chapter. Do this before you give a reason for a form or state a rule you are not certain of, rather than reconstructing it from memory. Pass `topic` only to read a whole chapter.",
	parameters: referenceInput,
	executionMode: "sequential",
	execute: serverExecute("slovak_reference", referenceInput, async ({ query, topic }) => {
		try {
			if (query) return referencePassages(query);
			if (topic) return fs.readFileSync(path.join(REFERENCE_DIR, `${topic}.md`), "utf-8");
			return "Pass `query` with the point you are explaining.";
		} catch {
			return "The Slovak reference is not available here. Say you are not certain rather than guessing.";
		}
	}),
};

const enqueueInput = Type.Object({
	words: Type.Array(Type.String({ minLength: 1 }), {
		minItems: 1,
		maxItems: 20,
		description: "Words taught in this session — lemmas (with diacritics) or dictionary slugs from lookup_word.",
	}),
});

function addToReviewTool(seam: ReviewSeam): AgentTool<typeof enqueueInput> {
	return {
		name: "add_to_review",
		label: "add_to_review",
		description:
			"Add words this session actually taught to the learner's spaced-review deck (cloze sentences scheduled with FSRS), so they come back before they are forgotten. Use lemmas or slugs; words the dictionary lacks are reported back, not added.",
		parameters: enqueueInput,
		execute: serverExecute("add_to_review", enqueueInput, async ({ words }) => {
			const lexicon = loadLexicon();
			const slugs: string[] = [];
			const unknown: string[] = [];
			for (const w of words) {
				const byLemma = lookupWord(w);
				const entry = lexicon?.bySlug.get(w) ?? (byLemma.match === "exact" ? byLemma.entries[0] : undefined);
				if (entry) slugs.push(entry.slug);
				else unknown.push(w);
			}
			const added = seam.enqueue(slugs);
			const skipped = slugs.filter((s) => !added.includes(s));
			return [
				added.length ? `Added to review: ${added.join(", ")}.` : "Nothing new was added.",
				skipped.length ? `Already in the deck or without a usable sentence: ${skipped.join(", ")}.` : "",
				unknown.length ? `Not in the dictionary: ${unknown.join(", ")}.` : "",
			]
				.filter(Boolean)
				.join(" ");
		}),
	};
}

const statusInput = Type.Object({});

function reviewStatusTool(seam: ReviewSeam): AgentTool<typeof statusInput> {
	return {
		name: "review_status",
		label: "review_status",
		description:
			"The learner's spaced-review deck at a glance: how many words, how many are stable, how many are due, and which words keep being missed in Review. Read it when choosing vocabulary for checks or practice.",
		parameters: statusInput,
		execute: serverExecute("review_status", statusInput, async () => seam.digest()),
	};
}

/** The language tool set for one agent. */
export function languageTools(review?: ReviewSeam): Record<string, AgentTool<any>> {
	const tools: Record<string, AgentTool<any>> = {};
	if (loadLexicon()) tools.lookup_word = lookupWordTool;
	const profile = activeProfile();
	if (profile === "slovak") {
		tools.check_slovak = checkTool("slovak");
		tools.slovak_reference = slovakReferenceTool;
	}
	if (profile === "russian" || profile === "estonian") tools[`check_${profile}`] = checkTool(profile);
	if (review) {
		tools.add_to_review = addToReviewTool(review);
		tools.review_status = reviewStatusTool(review);
	}
	return tools;
}
