/**
 * Grading and distractor eval: how often a right answer is marked wrong
 * (false negative), how often a real mistake is accepted (false positive),
 * whether a Listen miss is put down to the right cause, and whether any
 * lesson shows a wrong option that is in fact right or shows one option twice.
 *
 *   bun scripts/eval-grading.ts            print the tables
 *   bun scripts/eval-grading.ts --json     the same as JSON
 *   bun scripts/eval-grading.ts --examples list every case that failed
 *   bun scripts/eval-grading.ts --write-mark-forms
 *                                          regenerate src/core/mark-forms.ts
 *
 * Slovak reads curriculum/slovak/lexicon.json; Russian and Estonian read
 * the fixture lexicons under scripts/fixtures/languages/ (their real
 * lexicons are built per learner into data/, which this never opens).
 * Nothing here calls a model.
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import type { Lexicon } from "../src/agent/lexicon.ts";
import { buildNeighborIndex, chooseOptions, neighbors } from "../src/core/distractors.ts";
import { compareAnswer, foldDiacritics, normalizeAnswer, type AnswerVerdict } from "../src/core/language.ts";
import {
	allUnits,
	buildLesson,
	glossSenses,
	gradeListen,
	rng,
	sameSentence,
	sentenceTokens,
	type LessonItem,
	type UnitId,
	type UnitStage,
} from "../src/core/lesson.ts";
import { LISTEN_CAUSES, readTyped, type ListenCause, type ListenKind } from "../src/core/listen-analysis.ts";
import { SLOVAK_MARK_FORMS } from "../src/core/mark-forms-data.ts";
import { meaningKey } from "../src/core/meaning-key.ts";
import { exampleText } from "../src/core/review.ts";
import { loadAuditLexiconWithSource } from "./audit-content.ts";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

type Lang = "sk" | "ru" | "et";
const TAG: Record<Lang, string> = { sk: "sk-SK", ru: "ru-RU", et: "et-EE" };
const COURSE: Record<Lang, string> = { sk: "slovak", ru: "russian", et: "estonian" };

type Group =
	| "format"
	| "slip"
	| "synonym"
	| "cloze"
	| "order"
	| "dictation"
	| "case"
	| "tense"
	| "person"
	| "minimal-pair"
	| "mark-form"
	| "not-a-synonym";
type Grader = "type" | "listen" | "build";

export interface GradeCase {
	lang: Lang;
	group: Group;
	grader: Grader;
	expected: string;
	given: string;
	want: AnswerVerdict;
	alternatives?: string[];
	/** Listen and build: the whole sentence the blank stands in. */
	sentence?: string;
	note?: string;
}

const c = (
	lang: Lang,
	group: Group,
	grader: Grader,
	expected: string,
	given: string,
	want: AnswerVerdict,
	extra: Partial<GradeCase> = {},
): GradeCase => ({ lang, group, grader, expected, given, want, ...extra });

// ─── Typed answers ──────────────────────────────────────────────────────────

/** Ways a right answer arrives that grading must ignore: capitals, end
 *  punctuation, quotes the keyboard or a paste adds, stray spaces, and the
 *  invisible characters a copy from a web page brings along (zero-width
 *  space U+200B, soft hyphen U+00AD, no-break space U+00A0). */
const FORMATS: Array<[string, (w: string) => string]> = [
	["capital", (w) => w.charAt(0).toUpperCase() + w.slice(1)],
	["all caps", (w) => w.toUpperCase()],
	["full stop", (w) => `${w}.`],
	["exclamation", (w) => `${w}!`],
	["comma", (w) => `${w},`],
	["spaces", (w) => `  ${w} `],
	["low-high quotes", (w) => `„${w}“`],
	["single curly quotes", (w) => `‘${w}’`],
	["guillemets", (w) => `«${w}»`],
	["zero-width space", (w) => `${w}​`],
	["soft hyphen", (w) => `${w.slice(0, 2)}­${w.slice(2)}`],
	["ellipsis", (w) => `${w}…`],
];

const FORMAT_WORDS: Record<Lang, string[]> = {
	sk: ["školy", "ďakujem", "kávu", "ženou", "pôjdem", "ľudí", "chlieb", "čítam", "do videnia", "zatiaľ čo"],
	ru: ["школу", "спасибо", "воду", "книгу", "пойду", "работаю", "молоко", "чай", "до свидания", "мой"],
	et: ["kooli", "aitäh", "vett", "raamatut", "läksin", "sõber", "kõik", "tööl", "head aega", "homme"],
};

function formatCases(): GradeCase[] {
	const out: GradeCase[] = [];
	for (const lang of ["sk", "ru", "et"] as const) {
		FORMAT_WORDS[lang].forEach((word, i) => {
			for (let k = 0; k < 4; k++) {
				const [name, f] = FORMATS[(i * 4 + k) % FORMATS.length]!;
				out.push(c(lang, "format", "type", word, f(word), "exact", { note: name }));
			}
		});
		const multi = FORMAT_WORDS[lang].find((w) => w.includes(" "))!;
		out.push(c(lang, "format", "type", multi, multi.replace(" ", "  "), "exact", { note: "double space" }));
		out.push(c(lang, "format", "type", multi, multi.replace(" ", " "), "exact", { note: "no-break space" }));
	}
	return out;
}

const TYPED: GradeCase[] = [
	// Slovak: the marks are off, the word is the same word.
	c("sk", "slip", "type", "školy", "skoly", "accents"),
	c("sk", "slip", "type", "ďakujem", "dakujem", "accents"),
	c("sk", "slip", "type", "kávu", "kavu", "accents"),
	c("sk", "slip", "type", "ženou", "zenou", "accents"),
	c("sk", "slip", "type", "pôjdem", "pojdem", "accents"),
	c("sk", "slip", "type", "ľudí", "ludi", "accents"),
	c("sk", "slip", "type", "čítam", "citam", "accents"),
	c("sk", "slip", "type", "deťom", "detom", "accents"),
	c("sk", "slip", "type", "tiež", "tiez", "accents"),
	c("sk", "slip", "type", "ďakujem", "ďakujém", "accents", { note: "a mark too many" }),
	c("sk", "slip", "type", "veľký", "velký", "accents"),
	c("sk", "slip", "type", "mäso", "maso", "accents"),
	c("sk", "slip", "type", "kôň", "kon", "accents"),
	c("sk", "slip", "type", "vína", "vina", "accents", {
		note: "another word (guilt), kept as a spelling slip: tests/lanna.test.ts pins it",
	}),
	c("sk", "slip", "type", "chýba", "chyba", "accents", { note: "another word (mistake), same rule as vína" }),
	// Slovak: the marks are the case or person ending of the same word.
	c("sk", "mark-form", "type", "mestá", "mesta", "wrong", { note: "nominative plural typed as genitive singular" }),
	c("sk", "mark-form", "type", "slová", "slova", "wrong", { note: "nominative plural typed as genitive singular" }),
	c("sk", "mark-form", "type", "detí", "deti", "wrong", { note: "genitive plural typed as nominative plural" }),
	c("sk", "mark-form", "type", "vecí", "veci", "wrong", { note: "genitive plural typed as nominative plural" }),
	c("sk", "mark-form", "type", "dní", "dni", "wrong", { note: "genitive plural typed as nominative plural" }),
	c("sk", "mark-form", "type", "autá", "auta", "wrong", { note: "nominative plural typed as genitive singular" }),
	c("sk", "mark-form", "type", "možností", "možnosti", "wrong"),
	c("sk", "mark-form", "type", "spi", "spí", "wrong", { note: "imperative typed as third person" }),
	// Slovak: wrong case, tense or person.
	c("sk", "case", "type", "školy", "škola", "wrong"),
	c("sk", "case", "type", "školy", "škole", "wrong"),
	c("sk", "case", "type", "vodu", "voda", "wrong"),
	c("sk", "case", "type", "kávu", "káva", "wrong"),
	c("sk", "case", "type", "ženou", "žena", "wrong"),
	c("sk", "case", "type", "deťom", "deti", "wrong"),
	c("sk", "case", "type", "ľudí", "ľudia", "wrong"),
	c("sk", "case", "type", "mestá", "mesto", "wrong"),
	c("sk", "case", "type", "knihu", "kniha", "wrong"),
	c("sk", "case", "type", "mnou", "mňa", "wrong"),
	c("sk", "tense", "type", "pôjdem", "išiel", "wrong"),
	c("sk", "tense", "type", "čítam", "čítal", "wrong"),
	c("sk", "tense", "type", "bude", "bol", "wrong"),
	c("sk", "person", "type", "pôjdem", "pôjdeš", "wrong"),
	c("sk", "person", "type", "čítam", "čítaš", "wrong"),
	c("sk", "person", "type", "sme", "ste", "wrong"),
	c("sk", "minimal-pair", "type", "byť", "biť", "wrong", { note: "to be / to beat" }),
	c("sk", "minimal-pair", "type", "my", "mi", "wrong", { note: "we / to me" }),
	c("sk", "minimal-pair", "type", "ty", "ti", "wrong", { note: "you / to you" }),
	// Slovak: other spellings and words that mean the same in every sentence.
	c("sk", "synonym", "type", "zase", "zas", "exact"),
	c("sk", "synonym", "type", "zase", "zasa", "exact"),
	c("sk", "synonym", "type", "späť", "naspäť", "exact"),
	c("sk", "synonym", "type", "späť", "naspat", "accents"),
	c("sk", "synonym", "type", "pretože", "lebo", "exact"),
	c("sk", "synonym", "type", "tiež", "taktiež", "exact"),
	c("sk", "synonym", "type", "dovidenia", "do videnia", "exact"),
	c("sk", "synonym", "type", "opäť", "znova", "exact"),
	c("sk", "synonym", "type", "znovu", "opäť", "exact"),
	c("sk", "synonym", "type", "opätovne", "opäť", "exact"),
	c("sk", "synonym", "type", "zatiaľ čo", "zatiaľčo", "exact"),
	c("sk", "synonym", "type", "ich", "nich", "exact", {
		alternatives: ["nich"],
		note: "same cell, after a preposition",
	}),
	c("sk", "synonym", "type", "neho", "ňho", "exact", { alternatives: ["ňho"] }),
	// Slovak: listed as twins once, but not the same word in every sentence.
	c("sk", "not-a-synonym", "type", "akoby", "ako by", "wrong", { note: "as if / how would" }),
	c("sk", "not-a-synonym", "type", "teraz", "nateraz", "wrong", { note: "now / for now" }),
	c("sk", "not-a-synonym", "type", "nateraz", "teraz", "wrong"),
	c("sk", "not-a-synonym", "type", "pokiaľ", "dokiaľ", "wrong", { note: "if, as far as / until" }),
	c("sk", "not-a-synonym", "type", "dokiaľ", "pokiaľ", "wrong"),
	c("sk", "not-a-synonym", "type", "stále", "stále ešte", "wrong", { note: "constantly / still" }),
	c("sk", "not-a-synonym", "type", "opäť", "opätovne", "wrong", { note: "again / repeatedly" }),
	// Slovak: a cloze with two blanks arrives joined by a space.
	c("sk", "cloze", "type", "zase prší", "zase, prší", "exact", { note: "comma typed into the first gap" }),
	c("sk", "cloze", "type", "som bol", "som. bol.", "exact"),
	c("sk", "cloze", "type", "som bol", "som bola", "wrong"),
	c("sk", "cloze", "type", "som bol", "som, bol", "exact"),

	// Russian: ё is written as е in most print, and a dictionary adds stress marks.
	c("ru", "slip", "type", "ещё", "еще", "exact", { note: "ё written as е" }),
	c("ru", "slip", "type", "всё", "все", "exact", { note: "ё written as е" }),
	c("ru", "slip", "type", "живёт", "живет", "exact"),
	c("ru", "slip", "type", "идёт", "идет", "exact"),
	c("ru", "slip", "type", "семьёй", "семьей", "exact"),
	c("ru", "slip", "type", "еще", "ещё", "exact", { note: "the reverse" }),
	c("ru", "slip", "type", "школу", "шко́лу", "exact", { note: "pasted with a stress mark" }),
	c("ru", "slip", "type", "молоко", "молоко́", "exact", { note: "pasted with a stress mark" }),
	c("ru", "slip", "type", "мой", "мoй", "exact", { note: "Latin o typed in a Cyrillic word" }),
	c("ru", "slip", "type", "чай", "чaй", "exact", { note: "Latin a typed in a Cyrillic word" }),
	c("ru", "slip", "type", "сестра", "cестра", "exact", { note: "Latin c typed in a Cyrillic word" }),
	c("ru", "slip", "type", "хорошо", "xорошо", "exact", { note: "Latin x typed in a Cyrillic word" }),
	// Russian: й is its own letter, not и with a mark.
	c("ru", "minimal-pair", "type", "мой", "мои", "wrong", { note: "my (singular) / my (plural)" }),
	c("ru", "minimal-pair", "type", "чай", "чаи", "wrong", { note: "tea / teas" }),
	c("ru", "minimal-pair", "type", "домой", "домои", "wrong"),
	c("ru", "minimal-pair", "type", "твой", "твои", "wrong"),
	c("ru", "minimal-pair", "type", "мои", "мой", "wrong"),
	c("ru", "minimal-pair", "type", "мать", "мат", "wrong", { note: "the soft sign is a letter" }),
	// Russian: wrong case, tense or person.
	c("ru", "case", "type", "школу", "школа", "wrong"),
	c("ru", "case", "type", "школу", "школе", "wrong"),
	c("ru", "case", "type", "воду", "вода", "wrong"),
	c("ru", "case", "type", "книгу", "книга", "wrong"),
	c("ru", "case", "type", "книгу", "книги", "wrong"),
	c("ru", "case", "type", "молоко", "молока", "wrong"),
	c("ru", "case", "type", "чай", "чая", "wrong"),
	c("ru", "case", "type", "мной", "меня", "wrong"),
	c("ru", "case", "type", "мой", "моя", "wrong"),
	c("ru", "tense", "type", "пойду", "пошёл", "wrong"),
	c("ru", "tense", "type", "работаю", "работал", "wrong"),
	c("ru", "tense", "type", "читаю", "читал", "wrong"),
	c("ru", "person", "type", "пойду", "пойдёшь", "wrong"),
	c("ru", "person", "type", "работаю", "работаем", "wrong"),
	c("ru", "person", "type", "живу", "живёт", "wrong"),
	c("ru", "person", "type", "живёт", "живет", "exact", { note: "ё written as е, same person" }),
	// Russian: the second instrumental spelling is the same cell.
	c("ru", "synonym", "type", "ею", "ей", "exact", { alternatives: ["ей"] }),
	c("ru", "synonym", "type", "мной", "мною", "exact", { alternatives: ["мною"] }),
	c("ru", "synonym", "type", "ей", "ею", "exact", { alternatives: ["ею"] }),
	c("ru", "cloze", "type", "я иду", "я, иду", "exact"),
	c("ru", "cloze", "type", "я иду", "я идёт", "wrong"),

	// Estonian: õ ä ö ü left off the keyboard.
	c("et", "slip", "type", "kõik", "koik", "accents"),
	c("et", "slip", "type", "sõber", "sober", "accents"),
	c("et", "slip", "type", "aitäh", "aitah", "accents"),
	c("et", "slip", "type", "läksin", "laksin", "accents"),
	c("et", "slip", "type", "lähen", "lahen", "accents"),
	c("et", "slip", "type", "hästi", "hasti", "accents"),
	c("et", "slip", "type", "täna", "tana", "accents"),
	c("et", "slip", "type", "küsin", "kusin", "accents"),
	// Estonian: wrong case, tense or person; length is a letter.
	c("et", "case", "type", "kooli", "kool", "wrong", { note: "illative typed as nominative" }),
	c("et", "case", "type", "kooli", "koolis", "wrong", { note: "into / in" }),
	c("et", "case", "type", "koolis", "kooli", "wrong"),
	c("et", "case", "type", "vett", "vesi", "wrong", { note: "partitive typed as nominative" }),
	c("et", "case", "type", "raamatut", "raamat", "wrong", { note: "partial object typed as nominative" }),
	c("et", "case", "type", "tööl", "töö", "wrong"),
	c("et", "case", "type", "sõber", "sõbra", "wrong"),
	c("et", "case", "type", "linna", "linnas", "wrong"),
	c("et", "tense", "type", "läksin", "lähen", "wrong"),
	c("et", "tense", "type", "olin", "olen", "wrong"),
	c("et", "person", "type", "lähen", "lähed", "wrong"),
	c("et", "person", "type", "läksin", "läks", "wrong"),
	c("et", "person", "type", "elan", "elab", "wrong"),
	c("et", "minimal-pair", "type", "linna", "lina", "wrong", { note: "of the town / linen" }),
	c("et", "minimal-pair", "type", "kala", "kalla", "wrong", { note: "fish / pour" }),
	c("et", "minimal-pair", "type", "tuli", "tulli", "wrong", { note: "came / into the customs" }),
	c("et", "minimal-pair", "type", "homme", "home", "wrong"),
	// Estonian: kuid and ent can always be aga, aga cannot always be kuid.
	c("et", "synonym", "type", "kuid", "aga", "exact"),
	c("et", "synonym", "type", "kuid", "ent", "exact"),
	c("et", "synonym", "type", "ent", "aga", "exact"),
	c("et", "synonym", "type", "ent", "kuid", "exact"),
	c("et", "not-a-synonym", "type", "aga", "kuid", "wrong", { note: "aga is also a particle" }),
	c("et", "not-a-synonym", "type", "aga", "ent", "wrong"),
	c("et", "cloze", "type", "ma lähen", "ma, lähen", "exact"),
	c("et", "cloze", "type", "ma lähen", "ma läks", "wrong"),
];

// ─── Listening: the blank, a phrase, or the whole sentence ──────────────────

const LISTEN: GradeCase[] = [
	c("sk", "dictation", "listen", "školy", "Idem do školy", "exact", { sentence: "Idem do školy." }),
	c("sk", "dictation", "listen", "školy", "do školy", "exact", {
		sentence: "Idem do školy.",
		note: "the phrase around the blank",
	}),
	c("sk", "dictation", "listen", "školy", "idem do skoly", "accents", { sentence: "Idem do školy." }),
	c("sk", "dictation", "listen", "školy", "Idem  do školy!", "exact", { sentence: "Idem do školy." }),
	c("sk", "dictation", "listen", "knihy", "mám dve tri knihy", "exact", {
		sentence: "Mám dve-tri knihy.",
		note: "a hyphen is a word break to the ear",
	}),
	c("sk", "dictation", "listen", "knihy", "dve tri knihy", "exact", { sentence: "Mám dve-tri knihy." }),
	c("sk", "dictation", "listen", "ďalej", "d'alej", "accents", { sentence: "Choď ďalej." }),
	c("sk", "case", "listen", "školy", "škole", "wrong", { sentence: "Idem do školy." }),
	c("sk", "case", "listen", "školy", "idem do škole", "wrong", { sentence: "Idem do školy." }),
	c("sk", "mark-form", "listen", "vecí", "veci", "wrong", { sentence: "Mám veľa vecí." }),
	c("sk", "mark-form", "listen", "vecí", "mám veľa veci", "wrong", { sentence: "Mám veľa vecí." }),
	c("sk", "case", "listen", "školy", "do", "wrong", {
		sentence: "Idem do školy.",
		note: "the wrong word of the phrase",
	}),
	c("sk", "case", "listen", "školy", "idem do", "wrong", {
		sentence: "Idem do školy.",
		note: "a run without the blank",
	}),
	c("ru", "dictation", "listen", "чай", "Я пью чай", "exact", { sentence: "Я пью чай." }),
	c("ru", "dictation", "listen", "чай", "пью чай", "exact", { sentence: "Я пью чай." }),
	c("ru", "dictation", "listen", "раз", "еще раз", "exact", { sentence: "Ещё раз." }),
	c("ru", "minimal-pair", "listen", "чай", "чаи", "wrong", { sentence: "Я пью чай." }),
	c("ru", "minimal-pair", "listen", "чай", "я пью чаи", "wrong", { sentence: "Я пью чай." }),
	c("ru", "case", "listen", "школу", "в школе", "wrong", { sentence: "Я иду в школу." }),
	c("et", "dictation", "listen", "kooli", "Ma lähen kooli", "exact", { sentence: "Ma lähen kooli." }),
	c("et", "dictation", "listen", "kooli", "lähen kooli", "exact", { sentence: "Ma lähen kooli." }),
	c("et", "dictation", "listen", "kooli", "ma lahen kooli", "accents", { sentence: "Ma lähen kooli." }),
	c("et", "case", "listen", "kooli", "koolis", "wrong", { sentence: "Ma lähen kooli." }),
	c("et", "minimal-pair", "listen", "linna", "ma lähen lina", "wrong", { sentence: "Ma lähen linna." }),
];

// ─── Word bank: the sentence rebuilt ────────────────────────────────────────

const BUILD: GradeCase[] = [
	c("sk", "order", "build", "", "Idem do školy zajtra.", "exact", {
		sentence: "Zajtra idem do školy.",
		note: "a time word moved to the end",
	}),
	c("sk", "order", "build", "", "Zajtra idem do školy.", "exact", { sentence: "Idem do školy zajtra." }),
	c("sk", "order", "build", "", "Pijem kávu ráno.", "exact", { sentence: "Ráno pijem kávu." }),
	c("sk", "order", "build", "", "Doma čítam knihy.", "exact", { sentence: "Čítam knihy doma." }),
	c("sk", "order", "build", "", "Často varím večeru.", "exact", { sentence: "Varím večeru často." }),
	c("sk", "order", "build", "", "zajtra idem do školy", "exact", {
		sentence: "Zajtra idem do školy.",
		note: "no capital, no stop",
	}),
	c("sk", "order", "build", "", "Som bol doma včera.", "wrong", {
		sentence: "Včera som bol doma.",
		note: "som cannot open a sentence",
	}),
	c("sk", "order", "build", "", "Sa volám Peter.", "wrong", { sentence: "Volám sa Peter." }),
	c("sk", "order", "build", "", "Do idem školy zajtra.", "wrong", { sentence: "Zajtra idem do školy." }),
	c("sk", "order", "build", "", "Idem zajtra školy do.", "wrong", { sentence: "Zajtra idem do školy." }),
	c("sk", "case", "build", "", "Zajtra idem do škola.", "wrong", { sentence: "Zajtra idem do školy." }),
	c("sk", "order", "build", "", "Mi ho daj.", "wrong", { sentence: "Daj mi ho." }),
	c("ru", "order", "build", "", "Я иду в школу завтра.", "exact", { sentence: "Завтра я иду в школу." }),
	c("ru", "order", "build", "", "Я пью кофе утром.", "exact", { sentence: "Утром я пью кофе." }),
	c("ru", "order", "build", "", "Дома я читаю.", "exact", { sentence: "Я читаю дома." }),
	c("ru", "order", "build", "", "В школу иду я завтра.", "wrong", { sentence: "Завтра я иду в школу." }),
	c("ru", "case", "build", "", "Завтра я иду в школа.", "wrong", { sentence: "Завтра я иду в школу." }),
	c("ru", "order", "build", "", "Школу в я иду завтра.", "wrong", { sentence: "Завтра я иду в школу." }),
	c("et", "order", "build", "", "Ma lähen homme kooli.", "exact", { sentence: "Ma lähen homme kooli." }),
	c("et", "order", "build", "", "ma lähen homme kooli", "exact", { sentence: "Ma lähen homme kooli." }),
	c("et", "order", "build", "", "Kooli ma homme lähen.", "wrong", { sentence: "Ma lähen homme kooli." }),
	c("et", "case", "build", "", "Ma lähen homme koolis.", "wrong", { sentence: "Ma lähen homme kooli." }),
];

export function gradingCases(): GradeCase[] {
	return [...formatCases(), ...TYPED, ...LISTEN, ...BUILD];
}

function grade(k: GradeCase): AnswerVerdict {
	const tag = TAG[k.lang];
	if (k.grader === "type") return compareAnswer(k.expected, k.given, tag, k.alternatives ?? []);
	if (k.grader === "listen") {
		const sentence = k.sentence!;
		const at = sentence.indexOf(k.expected);
		return gradeListen({ answer: k.expected, sentence, before: sentence.slice(0, Math.max(0, at)) }, k.given, tag);
	}
	return sameSentence(sentenceTokens(k.sentence!), sentenceTokens(k.given), tag) ? "exact" : "wrong";
}

// ─── Listen causes ──────────────────────────────────────────────────────────

export interface CauseCase {
	lang: Lang;
	sentence: string;
	given: string;
	want: ListenCause;
	stretch?: string[];
}

const cc = (lang: Lang, sentence: string, given: string, want: ListenCause, stretch?: string[]): CauseCase => ({
	lang,
	sentence,
	given,
	want,
	...(stretch ? { stretch } : {}),
});

const CAUSES: CauseCase[] = [
	cc("sk", "Kde sú kľúče?", "Kde sú kluče", "new-word", ["kľúče"]),
	cc("sk", "Videl som veľa ľudí.", "Videl som veľa ludí", "palatal"),
	cc("sk", "Vidím ťa.", "Vidím ta", "palatal"),
	cc("sk", "Hovorím so ženou.", "Hovorím so zenou", "hushing"),
	cc("sk", "Dám si kávu.", "Dám si kavu", "length"),
	cc("sk", "Pôjdem do školy.", "Pojdem do školy", "diphthong"),
	cc("sk", "Kúpil som chlieb.", "Kúpil som chleb", "diphthong"),
	cc("sk", "Je to dobrý film.", "Je to dobrí film", "spelling"),
	cc("sk", "Mäso je drahé.", "Meso je drahé", "spelling"),
	cc("sk", "Mám rád leto.", "Mám rát leto", "assimilation"),
	cc("sk", "Je tu sneh.", "Je tu snech", "assimilation"),
	cc("sk", "Bola v škole.", "Bola f škole", "assimilation"),
	cc("sk", "Idem do školy.", "Idem do škole", "ending"),
	cc("sk", "Čítam knihy.", "Čítam knihu.", "ending"),
	cc("sk", "To je moja mama.", "To je moje mama", "ending"),
	cc("sk", "Mám nový dom.", "Mám nový domy", "ending"),
	cc("sk", "Idem do školy.", "Idem školy", "small-word"),
	cc("sk", "Ráno pijem čiernu kávu.", "Ráno pijem kávu", "word-missed"),
	cc("sk", "Pijem vodu.", "Pijem tú vodu", "extra-word"),
	cc("sk", "Mám psa.", "Mám pás", "mishear"),
	cc("sk", "Čítam knihu.", "Čítam kmihu", "slip"),
	cc("sk", "Kde je stanica?", "Kde je stanixa", "slip"),
	cc("sk", "Bývam v meste.", "Bývam v mesťe", "palatal"),
	cc("sk", "Kúpim si chlieb.", "Kúpim si chlib", "diphthong"),
	cc("ru", "Я иду в школу.", "Я иду в шкалу", "reduction"),
	cc("ru", "Это хорошо.", "Это харашо", "reduction"),
	cc("ru", "Это вода.", "Это вада", "reduction"),
	cc("ru", "Спасибо.", "Спосибо", "reduction"),
	cc("ru", "Я вижу хлеб.", "Я вижу хлеп", "assimilation"),
	cc("ru", "Сегодня холодно.", "Севодня холодно", "assimilation"),
	cc("ru", "Это мой друг.", "Это мой друк", "assimilation"),
	cc("ru", "Он пишет письмо.", "Он пишет писмо", "soft-sign"),
	cc("ru", "Я читаю книгу.", "Я читаю книги", "ending"),
	cc("ru", "Мы были в городе.", "Мы были городе", "small-word"),
	cc("ru", "Я люблю тебя.", "Я любю тебя", "slip"),
	cc("ru", "Где моя сумка?", "Где мая сумка", "reduction"),
	cc("ru", "Я пью чай.", "Я пью чаи", "ending"),
	cc("ru", "Ты знаешь его?", "Ты знаешь", "word-missed"),
	cc("ru", "Я живу в Москве.", "Я живу в Москве сейчас", "extra-word"),
	cc("ru", "У меня есть собака.", "У меня есть сабака", "new-word", ["собака"]),
	cc("et", "Ma lähen kooli.", "Ma lähen koli", "quantity"),
	cc("et", "Ma joon vett.", "Ma joon vet", "quantity"),
	cc("et", "Ta tuli koju.", "Ta tulli koju", "quantity"),
	cc("et", "Ma elan Tallinnas.", "Ma elan Tallinas", "quantity"),
	cc("et", "Ma tulen homme.", "Ma tulen home", "quantity"),
	cc("et", "Ta sööb leiba.", "Ta sööb leipa", "quantity"),
	cc("et", "Kõik on hästi.", "Kõik on hasti", "vowel"),
	cc("et", "Ta on tööl.", "Ta on tool täna", "vowel"),
	cc("et", "Ma lähen kooli.", "Ma lähän kooli", "vowel"),
	cc("et", "Ma loen raamatut.", "Ma loen raamatu", "ending"),
	cc("et", "Ma olen kodus.", "Ma olen kodu", "ending"),
	cc("et", "Täna on ilus ilm.", "Täna on ilus ilma", "ending"),
	cc("et", "Ta on minu sõber.", "Ta on minu sõbra", "ending"),
	cc("et", "Ma ei tea.", "Ma tea", "small-word"),
	cc("et", "Ma lähen poodi.", "Ma lähen täna poodi", "extra-word"),
	cc("et", "See on väga hea.", "See on väka hea", "new-word", ["väga"]),
];

/** The cause the analysis gives a miss: its first difference, as the
 *  Mistakes page tallies it. "None" when it found no difference. */
function causeOf(k: CauseCase): ListenCause | "none" {
	const errors = readTyped(k.sentence, k.given, k.stretch ?? [], TAG[k.lang]);
	return errors[0]?.cause ?? "none";
}

// ─── Distractors in every lesson ────────────────────────────────────────────

export interface DistractorFinding {
	lang: Lang;
	unit: string;
	seed: number;
	kind: "choose" | "build" | "meaning" | "meaning-neighbors";
	problem: "duplicate" | "accepted-as-right" | "same-meaning" | "other-translation";
	answer: string;
	option: string;
	sentence: string;
}

export interface DistractorStats {
	lang: Lang;
	lexicon: "real" | "fixture" | "none";
	lessons: number;
	items: number;
	options: number;
	findings: DistractorFinding[];
}

const STAGES: UnitStage[] = ["new", "practiced", "strong"];
const SEEDS = [1, 2, 3];

function auditDistractors(lang: Lang): DistractorStats {
	const { lexicon, source } = loadAuditLexiconWithSource(COURSE[lang], ROOT);
	const stats: DistractorStats = { lang, lexicon: source, lessons: 0, items: 0, options: 0, findings: [] };
	if (!lexicon) return stats;
	const tag = TAG[lang];
	const globals = globalThis as Record<string, unknown>;
	const previous = globals.__lannaCourse;
	const coursePath = path.join(ROOT, "curriculum", COURSE[lang], "course.json");
	globals.__lannaCourse = lang === "sk" ? undefined : JSON.parse(fs.readFileSync(coursePath, "utf-8"));
	const translationsOf = sentenceTranslations(lexicon);
	const index = buildNeighborIndex(
		lexicon.entries.flatMap((e) => e.examples.filter((x) => !x.rejected).map((x) => x.en ?? "")),
	);
	try {
		const units = allUnits().filter((u) => u.kind === "words" || u.kind === "grammar");
		for (const unit of units)
			for (const stage of STAGES)
				for (const seed of SEEDS) {
					const plan = buildLesson(lexicon.entries, unit.id as UnitId, { seed, stage });
					if (plan.items.length === 0) continue;
					stats.lessons++;
					for (const item of plan.items) {
						stats.items++;
						const found = (kind: DistractorFinding["kind"], problem: DistractorFinding["problem"], option: string) =>
							stats.findings.push({
								lang,
								unit: unit.id,
								seed,
								kind,
								problem,
								answer: kind.startsWith("meaning") ? item.translation : item.answer,
								option,
								sentence: item.sentence,
							});
						if (item.kind === "choose") checkChoice(item, tag, found, lexicon, (n) => (stats.options += n));
						if (item.kind === "build") checkBank(item, tag, found, (n) => (stats.options += n));
						if (item.kind === "meaning") {
							checkMeanings(item, item.options ?? [], "meaning", translationsOf, found, (n) => (stats.options += n));
							const wrong = (item.options ?? []).filter((o) => o !== item.translation);
							const better = chooseOptions(
								item.translation,
								[],
								neighbors(index, item.translation),
								wrong,
								rng(seed),
								3,
								[...(translationsOf.get(sentenceKey(item.sentence)) ?? [])],
							);
							checkMeanings(
								item,
								better.options,
								"meaning-neighbors",
								translationsOf,
								found,
								(n) => (stats.options += n),
							);
						}
					}
				}
	} finally {
		globals.__lannaCourse = previous;
	}
	return stats;
}

const sentenceKey = (s: string) =>
	s
		.normalize("NFC")
		.toLowerCase()
		.replace(/[^\p{L}\p{N} ]+/gu, "")
		.replace(/\s+/g, " ")
		.trim();

function sentenceTranslations(lexicon: Lexicon): Map<string, Set<string>> {
	const out = new Map<string, Set<string>>();
	for (const e of lexicon.entries)
		for (const x of e.examples) {
			if (x.rejected || !x.en) continue;
			const k = sentenceKey(exampleText(x));
			const set = out.get(k) ?? new Set<string>();
			set.add(x.en);
			out.set(k, set);
		}
	return out;
}

type Found = (kind: DistractorFinding["kind"], problem: DistractorFinding["problem"], option: string) => void;

function checkChoice(item: LessonItem, tag: string, found: Found, lexicon: Lexicon, count: (n: number) => void): void {
	const options = item.options ?? [];
	count(options.length - 1);
	const seen = new Set<string>();
	for (const o of options) {
		const k = normalizeAnswer(o, tag);
		if (seen.has(k)) found("choose", "duplicate", o);
		seen.add(k);
		if (o === item.answer) continue;
		if (compareAnswer(item.answer, o, tag, item.alternatives ?? []) === "exact")
			found("choose", "accepted-as-right", o);
	}
	if (item.unit !== "words" && !lexicon.bySlug.get(item.slug)?.cat?.startsWith("noun") && item.form) return;
	const own = glossSenses(lexicon.bySlug.get(item.slug)?.en);
	for (const o of options) {
		if (o === item.answer) continue;
		const entries = lexicon.byForm.get(o.toLocaleLowerCase(tag)) ?? [];
		if (entries.some((e) => e.slug !== item.slug && [...glossSenses(e.en)].some((s) => own.has(s))))
			found("choose", "same-meaning", o);
	}
}

function checkBank(item: LessonItem, tag: string, found: Found, count: (n: number) => void): void {
	const tokens = item.tokens ?? [];
	const bank = [...(item.bank ?? [])];
	for (const t of tokens) bank.splice(bank.indexOf(t), 1);
	count(bank.length);
	const bare = (w: string) => normalizeAnswer(w, tag).replace(/[,.;:!?]+$/u, "");
	const words = new Set(tokens.map(bare));
	for (const extra of bank) {
		if (words.has(bare(extra))) found("build", "duplicate", extra);
		if (compareAnswer(item.answer, extra, tag, item.alternatives ?? []) === "exact")
			found("build", "accepted-as-right", extra);
	}
}

function checkMeanings(
	item: LessonItem,
	options: readonly string[],
	kind: DistractorFinding["kind"],
	translationsOf: Map<string, Set<string>>,
	found: Found,
	count: (n: number) => void,
): void {
	count(options.length - 1);
	const own = meaningKey(item.translation);
	const others = new Set([...(translationsOf.get(sentenceKey(item.sentence)) ?? [])].map(meaningKey));
	const seen = new Set<string>();
	for (const o of options) {
		const k = meaningKey(o);
		if (seen.has(k)) found(kind, "duplicate", o);
		seen.add(k);
		if (o.trim() === item.translation.trim()) continue;
		if (k === own) found(kind, "same-meaning", o);
		else if (others.has(k)) found(kind, "other-translation", o);
	}
}

// ─── Forms of one word that differ only by marks ────────────────────────────

const MARK_FORMS_FILE = path.join(ROOT, "src", "core", "mark-forms-data.ts");

/** Every set of one Slovak word's forms that are spelled alike once the
 *  marks are off (mesta and mestá), from the forms the lexicon lists. */
export function slovakMarkFormGroups(): string[] {
	const raw = JSON.parse(fs.readFileSync(path.join(ROOT, "curriculum", "slovak", "lexicon.json"), "utf-8")) as {
		words: Array<{
			sk?: string;
			lemma?: string;
			forms?: string[];
			declension?: { singular: string[]; plural: string[] };
		}>;
	};
	const groups = new Set<string>();
	for (const e of raw.words) {
		const forms = new Set(
			[e.sk, e.lemma, ...(e.forms ?? []), ...(e.declension?.singular ?? []), ...(e.declension?.plural ?? [])]
				.filter((f): f is string => !!f && !f.includes(" "))
				.map((f) => f.normalize("NFC").toLocaleLowerCase("sk-SK")),
		);
		const byFold = new Map<string, string[]>();
		for (const f of forms) byFold.set(foldDiacritics(f), [...(byFold.get(foldDiacritics(f)) ?? []), f]);
		for (const same of byFold.values()) if (same.length > 1) groups.add(same.sort().join(" "));
	}
	return [...groups].sort();
}

function markFormsSource(groups: readonly string[]): string {
	const lines: string[] = [];
	let line = "";
	for (const g of groups) {
		const next = line ? `${line}|${g}` : g;
		if (next.length > 100 && line) {
			lines.push(line);
			line = g;
		} else line = next;
	}
	if (line) lines.push(line);
	const body = lines.map((l) => `\t${JSON.stringify(l)},`).join("\n");
	return `// Generated by \`bun scripts/eval-grading.ts --write-mark-forms\` from curriculum/slovak/lexicon.json.\n\nexport const SLOVAK_MARK_FORMS: readonly string[] = [\n${body}\n];\n`;
}

/** Whether the generated table still matches the lexicon. */
export function markFormsInSync(): boolean {
	return SLOVAK_MARK_FORMS.join("|") === slovakMarkFormGroups().join("|");
}

export function writeMarkForms(): void {
	fs.writeFileSync(MARK_FORMS_FILE, markFormsSource(slovakMarkFormGroups()));
}

// ─── Report ─────────────────────────────────────────────────────────────────

type Verdicts = Record<AnswerVerdict, Record<AnswerVerdict, number>>;
const emptyMatrix = (): Verdicts => ({
	exact: { exact: 0, accents: 0, wrong: 0 },
	accents: { exact: 0, accents: 0, wrong: 0 },
	wrong: { exact: 0, accents: 0, wrong: 0 },
});

export interface GradingReport {
	cases: number;
	matrix: Record<Lang | "all", Verdicts>;
	/** Right answers (want exact or accents) graded wrong. */
	falseNegatives: number;
	rightAnswers: number;
	/** Mistakes (want wrong) given any credit. */
	falsePositives: number;
	mistakes: number;
	/** Credit off by one step: exact graded accents, or the reverse. */
	creditMismatch: number;
	failures: Array<GradeCase & { got: AnswerVerdict }>;
	causes: {
		cases: number;
		causeRight: number;
		kindRight: number;
		failures: Array<CauseCase & { got: ListenCause | "none" }>;
	};
	distractors: DistractorStats[];
	distractorOptions: number;
	distractorFindings: number;
	/** src/core/mark-forms-data.ts lists what the lexicon does now. */
	markFormsInSync: boolean;
}

export function runGradingEval(opts: { distractors?: boolean } = {}): GradingReport {
	const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "lanna-eval-grading-"));
	const previousData = process.env.LANNA_DATA_DIR;
	process.env.LANNA_DATA_DIR = scratch;
	try {
		const cases = gradingCases();
		const matrix = { sk: emptyMatrix(), ru: emptyMatrix(), et: emptyMatrix(), all: emptyMatrix() };
		const failures: GradingReport["failures"] = [];
		let fn = 0;
		let fp = 0;
		let mismatch = 0;
		for (const k of cases) {
			const got = grade(k);
			matrix[k.lang][k.want][got]++;
			matrix.all[k.want][got]++;
			if (got === k.want) continue;
			failures.push({ ...k, got });
			if (k.want === "wrong") fp++;
			else if (got === "wrong") fn++;
			else mismatch++;
		}
		const causeFailures: GradingReport["causes"]["failures"] = [];
		let causeRight = 0;
		let kindRight = 0;
		for (const k of CAUSES) {
			const got = causeOf(k);
			const kind = (cause: ListenCause | "none"): ListenKind | "none" =>
				cause === "none" ? "none" : (LISTEN_CAUSES[cause]?.kind ?? "none");
			if (got === k.want) causeRight++;
			else causeFailures.push({ ...k, got });
			if (kind(got) === kind(k.want)) kindRight++;
		}
		const distractors = opts.distractors === false ? [] : (["sk", "ru", "et"] as const).map(auditDistractors);
		return {
			cases: cases.length,
			matrix,
			falseNegatives: fn,
			rightAnswers: cases.filter((k) => k.want !== "wrong").length,
			falsePositives: fp,
			mistakes: cases.filter((k) => k.want === "wrong").length,
			creditMismatch: mismatch,
			failures,
			causes: { cases: CAUSES.length, causeRight, kindRight, failures: causeFailures },
			distractors,
			distractorOptions: distractors.reduce((n, d) => n + d.options, 0),
			distractorFindings: distractors.reduce((n, d) => n + d.findings.length, 0),
			markFormsInSync: markFormsInSync(),
		};
	} finally {
		if (previousData === undefined) delete process.env.LANNA_DATA_DIR;
		else process.env.LANNA_DATA_DIR = previousData;
		fs.rmSync(scratch, { recursive: true, force: true });
	}
}

const pct = (n: number, d: number) => (d === 0 ? "n/a" : `${((100 * n) / d).toFixed(1)}%`);

function printReport(r: GradingReport, examples: boolean): void {
	console.log(`Grading: ${r.cases} cases`);
	console.log(
		`  false negatives  ${r.falseNegatives}/${r.rightAnswers} = ${pct(r.falseNegatives, r.rightAnswers)}  (a right answer marked wrong)`,
	);
	console.log(
		`  false positives  ${r.falsePositives}/${r.mistakes} = ${pct(r.falsePositives, r.mistakes)}  (a mistake given credit)`,
	);
	console.log(`  credit one step off  ${r.creditMismatch}  (exact graded accents, or the reverse)`);
	console.log("\n  want \\ got        exact  accents  wrong");
	for (const lang of ["sk", "ru", "et", "all"] as const) {
		for (const want of ["exact", "accents", "wrong"] as const) {
			const row = r.matrix[lang][want];
			if (row.exact + row.accents + row.wrong === 0) continue;
			console.log(
				`  ${lang.padEnd(3)} ${want.padEnd(8)}     ${String(row.exact).padStart(5)}  ${String(row.accents).padStart(7)}  ${String(row.wrong).padStart(5)}`,
			);
		}
	}
	console.log(
		`\nListen causes: ${r.causes.cases} cases, cause ${pct(r.causes.causeRight, r.causes.cases)}, kind ${pct(r.causes.kindRight, r.causes.cases)}`,
	);
	console.log(
		`\nMark forms: ${r.markFormsInSync ? "in sync with the lexicon" : "out of date, run with --write-mark-forms"}`,
	);
	console.log(`\nDistractors: ${r.distractorFindings} problems in ${r.distractorOptions} wrong options`);
	for (const d of r.distractors) {
		const by = new Map<string, number>();
		for (const f of d.findings) by.set(`${f.kind}/${f.problem}`, (by.get(`${f.kind}/${f.problem}`) ?? 0) + 1);
		console.log(
			`  ${d.lang} (${d.lexicon} lexicon) lessons=${d.lessons} items=${d.items} options=${d.options} problems=${d.findings.length} ${[...by].map(([k, n]) => `${k}=${n}`).join(" ")}`,
		);
	}
	if (!examples) return;
	console.log("\nGrading failures:");
	for (const f of r.failures)
		console.log(
			`  [${f.lang} ${f.grader} ${f.group}] ${JSON.stringify(f.expected || f.sentence)} ← ${JSON.stringify(f.given)}: want ${f.want}, got ${f.got}${f.note ? ` (${f.note})` : ""}`,
		);
	console.log("\nCause failures:");
	for (const f of r.causes.failures)
		console.log(`  [${f.lang}] ${f.sentence} ← ${f.given}: want ${f.want}, got ${f.got}`);
	console.log("\nDistractor problems (first 40):");
	for (const d of r.distractors)
		for (const f of d.findings.slice(0, 40))
			console.log(
				`  [${f.lang} ${f.unit}#${f.seed} ${f.kind}/${f.problem}] ${JSON.stringify(f.answer)} vs ${JSON.stringify(f.option)} in ${JSON.stringify(f.sentence)}`,
			);
}

function main(): void {
	if (process.argv.includes("--write-mark-forms")) {
		writeMarkForms();
		console.log(`wrote ${path.relative(ROOT, MARK_FORMS_FILE)}`);
		return;
	}
	const report = runGradingEval();
	if (process.argv.includes("--json")) console.log(JSON.stringify(report, null, 2));
	else printReport(report, process.argv.includes("--examples"));
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) main();
