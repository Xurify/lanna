import { ATLAS_CASES, type AtlasCase } from "./grammar.ts";
import { foldDiacritics } from "./language.ts";
import type { Course } from "./course.ts";
import type { LexiconEntry } from "./review.ts";
import type { WordSearchMatch } from "./word-search.ts";

export interface CaseReferenceExample {
	text: string;
	en: string;
}

export interface CaseReferenceInfo {
	tag: string;
	english: string;
	native: string;
	question: string;
	role: string;
	markersLabel: string;
	markers: readonly string[];
	markerNote?: string;
	examples: readonly CaseReferenceExample[];
}

export interface PronounColumn {
	id: string;
	label: string;
	english: string;
}

export interface PronounCell {
	all: string;
	afterPrep: string | null;
	prepExample?: string;
	highlightAfterPrep?: boolean;
}

export interface PronounRow {
	caseTag: string;
	english: string;
	native: string;
	question: string;
	cells: Readonly<Record<string, PronounCell>>;
}

export interface PronounNote {
	title: string;
	body: string;
}

export interface PronounReference {
	languageId: string;
	languageCode: string;
	intro: string;
	hasAfterPrepToggle: boolean;
	columns: readonly PronounColumn[];
	rows: readonly PronounRow[];
	notes: readonly PronounNote[];
}

export interface NounDeclensionRow {
	caseTag: string;
	english: string;
	native: string;
	singular: string | null;
	plural: string | null;
}

export interface AdjectiveDeclensionRow {
	caseTag: string;
	english: string;
	native: string;
	masculine: string | null;
	feminine: string | null;
	neuter: string | null;
	plural: string | null;
}

export interface VerbPersonRow {
	person: "1st" | "2nd" | "3rd";
	singularHint: string;
	pluralHint: string;
	singular: string | null;
	plural: string | null;
}

export interface VerbTenseSection {
	id: string;
	label: string;
	rows: VerbPersonRow[];
}

export interface VerbPastGendered {
	masculine: string | null;
	feminine: string | null;
	neuter: string | null;
	plural: string | null;
}

export interface VerbImperative {
	singular: string | null;
	plural: string | null;
}

export type DeclensionTable =
	| {
			kind: "noun";
			source: "lexicon" | "tags" | "forms";
			rows: NounDeclensionRow[];
			otherForms: string[];
	  }
	| {
			kind: "adjective";
			rows: AdjectiveDeclensionRow[];
			otherForms: string[];
	  }
	| {
			kind: "verb";
			tenses: VerbTenseSection[];
			pastGendered: VerbPastGendered | null;
			imperative: VerbImperative | null;
			otherForms: string[];
	  }
	| {
			kind: "forms";
			forms: string[];
	  };

export interface GrammarLookupItem {
	slug: string;
	lemma: string;
	gloss: string;
	pos?: string;
	gender?: string;
	rank?: number;
	match?: WordSearchMatch;
	table: DeclensionTable;
	examples: Array<{ text: string; en?: string }>;
	referenceUrl?: string;
	referenceLabel?: string;
}

const ATLAS_TO_TAG: Readonly<Record<AtlasCase, string>> = {
	N: "nominative",
	G: "genitive",
	D: "dative",
	A: "accusative",
	L: "locative",
	I: "instrumental",
};

const CASE_ORDER = [
	"nominative",
	"genitive",
	"partitive",
	"dative",
	"accusative",
	"locative",
	"prepositional",
	"instrumental",
	"illative",
	"inessive",
	"elative",
	"allative",
	"adessive",
	"ablative",
	"translative",
	"terminative",
	"essive",
	"abessive",
	"comitative",
	"vocative",
] as const;

// Slovak case facts from Pravidlá slovenského pravopisu and
// .claude/skills/slovak-language/references/{grammar-core,valency-and-prepositions}.md.
const SLOVAK_CASES: Readonly<Record<string, CaseReferenceInfo>> = {
	nominative: {
		tag: "nominative",
		english: "nominative",
		native: "menný",
		question: "kto? čo?",
		role: "The subject of the sentence and the dictionary form.",
		markersLabel: "Common prepositions",
		markers: [],
		markerNote: "Used without a preposition.",
		examples: [
			{ text: "To je nový stôl.", en: "That is a new table." },
			{ text: "Peter číta knihu.", en: "Peter is reading a book." },
		],
	},
	genitive: {
		tag: "genitive",
		english: "genitive",
		native: "genitív",
		question: "koho? čoho?",
		role: "Possession, absence, origin, destination with do, and quantities from five up.",
		markersLabel: "Common prepositions",
		markers: ["bez", "do", "od", "u", "z / zo", "okolo"],
		examples: [
			{ text: "bez cukru", en: "without sugar" },
			{ text: "do školy", en: "to school" },
			{ text: "z Bratislavy", en: "from Bratislava" },
		],
	},
	dative: {
		tag: "dative",
		english: "dative",
		native: "datív",
		question: "komu? čomu?",
		role: "The recipient or person affected, and direction toward someone or something with k.",
		markersLabel: "Common prepositions",
		markers: ["k / ku", "proti"],
		examples: [
			{ text: "Pomáham bratovi.", en: "I am helping my brother." },
			{ text: "k lekárovi", en: "to the doctor" },
		],
	},
	accusative: {
		tag: "accusative",
		english: "accusative",
		native: "akuzatív",
		question: "koho? čo?",
		role: "The direct object of a verb, and motion onto or toward with na, pred, and za.",
		markersLabel: "Common prepositions",
		markers: ["pre", "cez", "na (motion)", "o (for / against)", "pred (motion)", "za (motion)"],
		examples: [
			{ text: "Vidím brata.", en: "I see my brother." },
			{ text: "Idem na poštu.", en: "I am going to the post office." },
			{ text: "pre teba", en: "for you" },
		],
	},
	locative: {
		tag: "locative",
		english: "locative",
		native: "lokál",
		question: "o kom? o čom?",
		role: "Static location or topic. Always follows a preposition.",
		markersLabel: "Common prepositions",
		markers: ["v / vo", "na (place)", "o (about / time)", "po (after / along)", "pri"],
		examples: [
			{ text: "v meste", en: "in the city" },
			{ text: "na stole", en: "on the table" },
			{ text: "o práci", en: "about work" },
		],
	},
	instrumental: {
		tag: "instrumental",
		english: "instrumental",
		native: "inštrumentál",
		question: "s kým? s čím?",
		role: "Accompaniment with s, means or transport without a preposition, and static position.",
		markersLabel: "Common prepositions",
		markers: ["s / so", "pred (place)", "za (place)", "nad (place)", "pod (place)", "medzi (place)"],
		examples: [
			{ text: "s kamarátom", en: "with a friend" },
			{ text: "autobusom", en: "by bus" },
			{ text: "pred domom", en: "in front of the house" },
		],
	},
};

// Russian case facts from .agents/skills/russian-language/references/{grammar-core,valency-and-prepositions}.md.
const RUSSIAN_CASES: Readonly<Record<string, CaseReferenceInfo>> = {
	nominative: {
		tag: "nominative",
		english: "nominative",
		native: "именительный",
		question: "кто? что?",
		role: "The subject of the sentence and the dictionary form.",
		markersLabel: "Common prepositions",
		markers: [],
		markerNote: "Used without a preposition.",
		examples: [
			{ text: "Студент читает книгу.", en: "The student is reading a book." },
			{ text: "Это мой брат.", en: "This is my brother." },
		],
	},
	genitive: {
		tag: "genitive",
		english: "genitive",
		native: "родительный",
		question: "кого? чего? откуда?",
		role: "Possession, absence with нет, origin, and quantities after numbers.",
		markersLabel: "Common prepositions",
		markers: ["без", "для", "до", "из", "около", "от", "после", "с / со (from)", "у"],
		examples: [
			{ text: "У меня нет времени.", en: "I have no time." },
			{ text: "из Москвы", en: "from Moscow" },
			{ text: "письмо от друга", en: "a letter from a friend" },
		],
	},
	dative: {
		tag: "dative",
		english: "dative",
		native: "дательный",
		question: "кому? чему?",
		role: "The recipient, age, impersonal states (мне надо, мне холодно), and motion toward a person with к.",
		markersLabel: "Common prepositions",
		markers: ["к / ко", "по", "благодаря"],
		examples: [
			{ text: "Я звоню маме.", en: "I am calling mom." },
			{ text: "Пойдём к врачу.", en: "Let's go to the doctor." },
		],
	},
	accusative: {
		tag: "accusative",
		english: "accusative",
		native: "винительный",
		question: "кого? что? куда?",
		role: "The direct object, motion into or onto with в / на, and time spans.",
		markersLabel: "Common prepositions",
		markers: ["в / во (motion)", "на (motion)", "через", "про", "за (motion)", "под (motion)"],
		examples: [
			{ text: "Я вижу брата.", en: "I see my brother." },
			{ text: "Мы идём в театр.", en: "We are going to the theater." },
		],
	},
	instrumental: {
		tag: "instrumental",
		english: "instrumental",
		native: "творительный",
		question: "кем? чем? с кем?",
		role: "Accompaniment with с, means or instrument, jobs after быть / работать, and static position.",
		markersLabel: "Common prepositions",
		markers: ["с / со", "перед", "за (place)", "над", "под (place)", "между"],
		examples: [
			{ text: "Мы гуляем с другом.", en: "We are walking with a friend." },
			{ text: "Я пишу карандашом.", en: "I write with a pencil." },
		],
	},
	prepositional: {
		tag: "prepositional",
		english: "prepositional",
		native: "предложный",
		question: "о ком? о чём? где?",
		role: "Static location and topic of speech or thought. Always follows a preposition.",
		markersLabel: "Common prepositions",
		markers: ["в / во (place)", "на (place)", "о / об / обо", "при"],
		examples: [
			{ text: "Они живут в Москве.", en: "They live in Moscow." },
			{ text: "Мы говорим о музыке.", en: "We are talking about music." },
		],
	},
	locative: {
		tag: "locative",
		english: "locative",
		native: "местный",
		question: "где?",
		role: "The second prepositional in stressed -у́ / -ю́ used for location with a small group of masculine nouns.",
		markersLabel: "Common prepositions",
		markers: ["в / во", "на"],
		examples: [
			{ text: "в лесу", en: "in the forest" },
			{ text: "на мосту", en: "on the bridge" },
		],
	},
	partitive: {
		tag: "partitive",
		english: "partitive",
		native: "частичный",
		question: "чего?",
		role: "The second genitive in -у / -ю for an amount of a substance with a small group of masculine nouns.",
		markersLabel: "Typical endings",
		markers: ["-у / -ю (singular only)"],
		examples: [
			{ text: "чашка чаю", en: "a cup of tea" },
			{ text: "много народу", en: "a lot of people" },
		],
	},
};

// Estonian case facts from .agents/skills/eesti-language/references/{grammar-core,valency-and-prepositions}.md.
const ESTONIAN_CASES: Readonly<Record<string, CaseReferenceInfo>> = {
	nominative: {
		tag: "nominative",
		english: "nominative",
		native: "nimetav",
		question: "kes? mis?",
		role: "Subject, dictionary form, and total plural object.",
		markersLabel: "Typical endings",
		markers: ["singular: base", "plural: -d"],
		examples: [
			{ text: "maja", en: "house" },
			{ text: "majad", en: "houses" },
		],
	},
	genitive: {
		tag: "genitive",
		english: "genitive",
		native: "omastav",
		question: "kelle? mille?",
		role: "Possession, singular total object, stem for other cases, and before postpositions.",
		markersLabel: "Common postpositions",
		markers: ["peal", "all", "ees", "taga", "juures", "jaoks", "kohta"],
		examples: [
			{ text: "laua peal", en: "on the table" },
			{ text: "arsti juures", en: "at the doctor's" },
		],
	},
	partitive: {
		tag: "partitive",
		english: "partitive",
		native: "osastav",
		question: "keda? mida?",
		role: "Partial or negative objects, unfinished actions, and nouns after numbers from two up.",
		markersLabel: "Common prepositions",
		markers: ["enne", "läbi", "mööda", "keset", "vastu"],
		examples: [
			{ text: "kaks raamatut", en: "two books" },
			{ text: "Ma ei ostnud raamatut.", en: "I did not buy a book." },
		],
	},
	illative: {
		tag: "illative",
		english: "illative",
		native: "sisseütlev",
		question: "kellesse? kuhu?",
		role: "Movement into an enclosed space.",
		markersLabel: "Typical endings",
		markers: ["-sse", "short form (tuppa, majja)", "pl. -desse / -tesse"],
		examples: [
			{ text: "majasse", en: "into the house" },
			{ text: "tuppa", en: "into the room" },
		],
	},
	inessive: {
		tag: "inessive",
		english: "inessive",
		native: "seesütlev",
		question: "kelles? kus?",
		role: "Location inside something.",
		markersLabel: "Typical endings",
		markers: ["-s", "pl. -des / -tes"],
		examples: [
			{ text: "majas", en: "in the house" },
			{ text: "Ma elan Tallinnas.", en: "I live in Tallinn." },
		],
	},
	elative: {
		tag: "elative",
		english: "elative",
		native: "seestütlev",
		question: "kellest? kust?",
		role: "Movement out of something, topic (about), and comparisons.",
		markersLabel: "Typical endings",
		markers: ["-st", "pl. -dest / -test", "prep. alates"],
		examples: [
			{ text: "majast", en: "out of the house" },
			{ text: "Räägime tööst.", en: "We are talking about work." },
		],
	},
	allative: {
		tag: "allative",
		english: "allative",
		native: "alaleütlev",
		question: "kellele? kuhu?",
		role: "Movement onto a surface, or the recipient of an action.",
		markersLabel: "Typical endings",
		markers: ["-le", "pl. -dele / -tele"],
		examples: [
			{ text: "lauale", en: "onto the table" },
			{ text: "Mulle meeldib see raamat.", en: "I like this book." },
		],
	},
	adessive: {
		tag: "adessive",
		english: "adessive",
		native: "alalütlev",
		question: "kellel? kus?",
		role: "Location on a surface, and possession (mul on).",
		markersLabel: "Typical endings",
		markers: ["-l", "pl. -del / -tel"],
		examples: [
			{ text: "laual", en: "on the table" },
			{ text: "Mul on aega.", en: "I have time." },
		],
	},
	ablative: {
		tag: "ablative",
		english: "ablative",
		native: "alaltütlev",
		question: "kellelt? kust?",
		role: "Movement off a surface, or from a person.",
		markersLabel: "Typical endings",
		markers: ["-lt", "pl. -delt / -telt"],
		examples: [
			{ text: "laualt", en: "off the table" },
			{ text: "emalt", en: "from mom" },
		],
	},
	translative: {
		tag: "translative",
		english: "translative",
		native: "saav",
		question: "kelleks? milleks?",
		role: "Becoming something, purpose, or a deadline.",
		markersLabel: "Typical endings",
		markers: ["-ks", "pl. -deks / -teks"],
		examples: [
			{ text: "arstiks", en: "into a doctor" },
			{ text: "homseks", en: "by tomorrow" },
		],
	},
	terminative: {
		tag: "terminative",
		english: "terminative",
		native: "rajav",
		question: "kelleni? milleni?",
		role: "Limit in time or space (until, up to).",
		markersLabel: "Typical endings",
		markers: ["-ni", "pl. -deni / -teni", "prep. kuni"],
		examples: [
			{ text: "kuni homseni", en: "until tomorrow" },
			{ text: "kuni jaamani", en: "up to the station" },
		],
	},
	essive: {
		tag: "essive",
		english: "essive",
		native: "olev",
		question: "kellena? millena?",
		role: "Role or state (as a teacher, as a child).",
		markersLabel: "Typical endings",
		markers: ["-na", "pl. -dena / -tena"],
		examples: [
			{ text: "arstina", en: "as a doctor" },
			{ text: "lapsena", en: "as a child" },
		],
	},
	abessive: {
		tag: "abessive",
		english: "abessive",
		native: "ilmaütlev",
		question: "kelleta? milleta?",
		role: "Absence (without).",
		markersLabel: "Typical endings",
		markers: ["-ta", "pl. -deta / -teta", "prep. ilma"],
		examples: [
			{ text: "ilma suhkruta", en: "without sugar" },
			{ text: "rahata", en: "without money" },
		],
	},
	comitative: {
		tag: "comitative",
		english: "comitative",
		native: "kaasaütlev",
		question: "kellega? millega?",
		role: "Accompaniment or tool/means (with).",
		markersLabel: "Typical endings",
		markers: ["-ga", "pl. -dega / -tega"],
		examples: [
			{ text: "sõbraga", en: "with a friend" },
			{ text: "bussiga", en: "by bus" },
		],
	},
};

const CASE_REFERENCES_BY_LANGUAGE: Readonly<Record<string, Readonly<Record<string, CaseReferenceInfo>>>> = {
	slovak: SLOVAK_CASES,
	russian: RUSSIAN_CASES,
	estonian: ESTONIAN_CASES,
};

export function caseReferenceFor(languageId: string, caseKey: string): CaseReferenceInfo | null {
	const normalized = ATLAS_TO_TAG[caseKey as AtlasCase] ?? caseKey.toLowerCase();
	return CASE_REFERENCES_BY_LANGUAGE[languageId]?.[normalized] ?? null;
}

export const SLOVAK_CASE_REFERENCE: Readonly<Record<AtlasCase, CaseReferenceInfo>> = {
	N: SLOVAK_CASES.nominative!,
	G: SLOVAK_CASES.genitive!,
	D: SLOVAK_CASES.dative!,
	A: SLOVAK_CASES.accusative!,
	L: SLOVAK_CASES.locative!,
	I: SLOVAK_CASES.instrumental!,
};

// Personal and reflexive pronoun forms from Pravidlá slovenského pravopisu
// and .claude/skills/slovak-language/references/adjectives-pronouns-numerals.md §2.
const SLOVAK_PRONOUN_REFERENCE: PronounReference = {
	languageId: "slovak",
	languageCode: "sk",
	intro: "Personal and reflexive pronouns across all six cases. Tap any cell to hear it.",
	hasAfterPrepToggle: true,
	columns: [
		{ id: "ja", label: "ja", english: "I" },
		{ id: "ty", label: "ty", english: "you (sg.)" },
		{ id: "on", label: "on / ono", english: "he / it" },
		{ id: "ona", label: "ona", english: "she" },
		{ id: "my", label: "my", english: "we" },
		{ id: "vy", label: "vy", english: "you (pl. / formal)" },
		{ id: "oni", label: "oni / ony", english: "they" },
		{ id: "reflexive", label: "sa / seba", english: "oneself" },
	],
	rows: [
		{
			caseTag: "nominative",
			english: "nominative",
			native: "menný",
			question: "kto? čo?",
			cells: {
				ja: { all: "ja", afterPrep: null },
				ty: { all: "ty", afterPrep: null },
				on: { all: "on / ono", afterPrep: null },
				ona: { all: "ona", afterPrep: null },
				my: { all: "my", afterPrep: null },
				vy: { all: "vy", afterPrep: null },
				oni: { all: "oni / ony", afterPrep: null },
				reflexive: { all: "—", afterPrep: null },
			},
		},
		{
			caseTag: "genitive",
			english: "genitive",
			native: "genitív",
			question: "koho? čoho?",
			cells: {
				ja: { all: "mňa, ma", afterPrep: "mňa", prepExample: "bezo mňa" },
				ty: { all: "teba, ťa", afterPrep: "teba", prepExample: "bez teba" },
				on: { all: "jeho, ho, neho", afterPrep: "neho", prepExample: "bez neho", highlightAfterPrep: true },
				ona: { all: "jej, nej", afterPrep: "nej", prepExample: "bez nej", highlightAfterPrep: true },
				my: { all: "nás", afterPrep: "nás", prepExample: "bez nás" },
				vy: { all: "vás", afterPrep: "vás", prepExample: "bez vás" },
				oni: { all: "ich, nich", afterPrep: "nich", prepExample: "bez nich", highlightAfterPrep: true },
				reflexive: { all: "seba, sa", afterPrep: "seba", prepExample: "od seba" },
			},
		},
		{
			caseTag: "dative",
			english: "dative",
			native: "datív",
			question: "komu? čomu?",
			cells: {
				ja: { all: "mne, mi", afterPrep: "mne", prepExample: "ku mne" },
				ty: { all: "tebe, ti", afterPrep: "tebe", prepExample: "k tebe" },
				on: { all: "jemu, mu, nemu", afterPrep: "nemu", prepExample: "k nemu", highlightAfterPrep: true },
				ona: { all: "jej, nej", afterPrep: "nej", prepExample: "k nej", highlightAfterPrep: true },
				my: { all: "nám", afterPrep: "nám", prepExample: "k nám" },
				vy: { all: "vám", afterPrep: "vám", prepExample: "k vám" },
				oni: { all: "im, nim", afterPrep: "nim", prepExample: "k nim", highlightAfterPrep: true },
				reflexive: { all: "sebe, si", afterPrep: "sebe", prepExample: "k sebe" },
			},
		},
		{
			caseTag: "accusative",
			english: "accusative",
			native: "akuzatív",
			question: "koho? čo?",
			cells: {
				ja: { all: "mňa, ma", afterPrep: "mňa", prepExample: "pre mňa" },
				ty: { all: "teba, ťa", afterPrep: "teba", prepExample: "pre teba" },
				on: {
					all: "jeho, ho, neho, -ňho",
					afterPrep: "neho, -ňho / -ň",
					prepExample: "pre neho",
					highlightAfterPrep: true,
				},
				ona: { all: "ju, ňu", afterPrep: "ňu", prepExample: "na ňu", highlightAfterPrep: true },
				my: { all: "nás", afterPrep: "nás", prepExample: "pre nás" },
				vy: { all: "vás", afterPrep: "vás", prepExample: "pre vás" },
				oni: { all: "ich, nich / ne", afterPrep: "nich / ne", prepExample: "pre nich", highlightAfterPrep: true },
				reflexive: { all: "seba, sa", afterPrep: "seba", prepExample: "na seba" },
			},
		},
		{
			caseTag: "locative",
			english: "locative",
			native: "lokál",
			question: "o kom? o čom?",
			cells: {
				ja: { all: "mne", afterPrep: "mne", prepExample: "o mne" },
				ty: { all: "tebe", afterPrep: "tebe", prepExample: "o tebe" },
				on: { all: "ňom", afterPrep: "ňom", prepExample: "o ňom", highlightAfterPrep: true },
				ona: { all: "nej", afterPrep: "nej", prepExample: "o nej", highlightAfterPrep: true },
				my: { all: "nás", afterPrep: "nás", prepExample: "o nás" },
				vy: { all: "vás", afterPrep: "vás", prepExample: "o vás" },
				oni: { all: "nich", afterPrep: "nich", prepExample: "o nich", highlightAfterPrep: true },
				reflexive: { all: "sebe", afterPrep: "sebe", prepExample: "o sebe" },
			},
		},
		{
			caseTag: "instrumental",
			english: "instrumental",
			native: "inštrumentál",
			question: "s kým? s čím?",
			cells: {
				ja: { all: "mnou", afterPrep: "mnou", prepExample: "so mnou" },
				ty: { all: "tebou", afterPrep: "tebou", prepExample: "s tebou" },
				on: { all: "ním", afterPrep: "ním", prepExample: "s ním", highlightAfterPrep: true },
				ona: { all: "ňou", afterPrep: "ňou", prepExample: "s ňou", highlightAfterPrep: true },
				my: { all: "nami", afterPrep: "nami", prepExample: "s nami" },
				vy: { all: "vami", afterPrep: "vami", prepExample: "s vami" },
				oni: { all: "nimi", afterPrep: "nimi", prepExample: "s nimi", highlightAfterPrep: true },
				reflexive: { all: "sebou", afterPrep: "sebou", prepExample: "so sebou" },
			},
		},
	],
	notes: [
		{
			title: "Short forms sit in second position",
			body: "Unstressed forms (ma, ťa, mi, ti, ho, mu, sa, si) follow the first stressed phrase in a clause: Včera som ho videl. Páči sa mi to.",
		},
		{
			title: "Long forms carry emphasis",
			body: "Use mňa, teba, mne, tebe, jeho, jemu, seba, sebe for contrast or at the start of a sentence: Mne sa to páči, jemu nie.",
		},
		{
			title: "After a preposition, third person adds n-",
			body: "Always use the long form after a preposition, and add n- for on, ono, ona, oni, ony: bez neho (genitive), k nemu (dative), na ňu (accusative), o ňom (locative), s nimi (instrumental).",
		},
		{
			title: "Plural accusative after a preposition splits by gender",
			body: "Use nich for male persons or mixed groups (Čakám na nich.) and ne for women, children, and things (Čakám na ne.).",
		},
	],
};

// Russian personal and reflexive pronouns from
// .agents/skills/russian-language/references/adjectives-pronouns-numerals.md §2 and Gramota.ru.
const RUSSIAN_PRONOUN_REFERENCE: PronounReference = {
	languageId: "russian",
	languageCode: "ru",
	intro: "Personal and reflexive pronouns across all six cases. Tap any cell to hear it.",
	hasAfterPrepToggle: true,
	columns: [
		{ id: "ya", label: "я", english: "I" },
		{ id: "ty", label: "ты", english: "you (sg.)" },
		{ id: "on", label: "он / оно", english: "he / it" },
		{ id: "ona", label: "она", english: "she" },
		{ id: "my", label: "мы", english: "we" },
		{ id: "vy", label: "вы", english: "you (pl. / formal)" },
		{ id: "oni", label: "они", english: "they" },
		{ id: "reflexive", label: "себя", english: "oneself" },
	],
	rows: [
		{
			caseTag: "nominative",
			english: "nominative",
			native: "именительный",
			question: "кто? что?",
			cells: {
				ya: { all: "я", afterPrep: null },
				ty: { all: "ты", afterPrep: null },
				on: { all: "он / оно", afterPrep: null },
				ona: { all: "она", afterPrep: null },
				my: { all: "мы", afterPrep: null },
				vy: { all: "вы", afterPrep: null },
				oni: { all: "они", afterPrep: null },
				reflexive: { all: "—", afterPrep: null },
			},
		},
		{
			caseTag: "genitive",
			english: "genitive",
			native: "родительный",
			question: "кого? чего?",
			cells: {
				ya: { all: "меня", afterPrep: "меня", prepExample: "у меня" },
				ty: { all: "тебя", afterPrep: "тебя", prepExample: "у тебя" },
				on: { all: "его, него", afterPrep: "него", prepExample: "без него", highlightAfterPrep: true },
				ona: { all: "её, неё", afterPrep: "неё", prepExample: "у неё", highlightAfterPrep: true },
				my: { all: "нас", afterPrep: "нас", prepExample: "у нас" },
				vy: { all: "вас", afterPrep: "вас", prepExample: "у вас" },
				oni: { all: "их, них", afterPrep: "них", prepExample: "у них", highlightAfterPrep: true },
				reflexive: { all: "себя", afterPrep: "себя", prepExample: "для себя" },
			},
		},
		{
			caseTag: "dative",
			english: "dative",
			native: "дательный",
			question: "кому? чему?",
			cells: {
				ya: { all: "мне", afterPrep: "мне", prepExample: "ко мне" },
				ty: { all: "тебе", afterPrep: "тебе", prepExample: "к тебе" },
				on: { all: "ему, нему", afterPrep: "нему", prepExample: "к нему", highlightAfterPrep: true },
				ona: { all: "ей, ней", afterPrep: "ней", prepExample: "к ней", highlightAfterPrep: true },
				my: { all: "нам", afterPrep: "нам", prepExample: "к нам" },
				vy: { all: "вам", afterPrep: "вам", prepExample: "к вам" },
				oni: { all: "им, ним", afterPrep: "ним", prepExample: "к ним", highlightAfterPrep: true },
				reflexive: { all: "себе", afterPrep: "себе", prepExample: "к себе" },
			},
		},
		{
			caseTag: "accusative",
			english: "accusative",
			native: "винительный",
			question: "кого? что?",
			cells: {
				ya: { all: "меня", afterPrep: "меня", prepExample: "про меня" },
				ty: { all: "тебя", afterPrep: "тебя", prepExample: "про тебя" },
				on: { all: "его, него", afterPrep: "него", prepExample: "про него", highlightAfterPrep: true },
				ona: { all: "её, неё", afterPrep: "неё", prepExample: "про неё", highlightAfterPrep: true },
				my: { all: "нас", afterPrep: "нас", prepExample: "про нас" },
				vy: { all: "вас", afterPrep: "вас", prepExample: "про вас" },
				oni: { all: "их, них", afterPrep: "них", prepExample: "про них", highlightAfterPrep: true },
				reflexive: { all: "себя", afterPrep: "себя", prepExample: "на себя" },
			},
		},
		{
			caseTag: "instrumental",
			english: "instrumental",
			native: "творительный",
			question: "кем? чем?",
			cells: {
				ya: { all: "мной (мною)", afterPrep: "мной", prepExample: "со мной" },
				ty: { all: "тобой", afterPrep: "тобой", prepExample: "с тобой" },
				on: { all: "им, ним", afterPrep: "ним", prepExample: "с ним", highlightAfterPrep: true },
				ona: { all: "ей, ней", afterPrep: "ней", prepExample: "с ней", highlightAfterPrep: true },
				my: { all: "нами", afterPrep: "нами", prepExample: "с нами" },
				vy: { all: "вами", afterPrep: "вами", prepExample: "с вами" },
				oni: { all: "ими, ними", afterPrep: "ними", prepExample: "с ними", highlightAfterPrep: true },
				reflexive: { all: "собой (собою)", afterPrep: "собой", prepExample: "с собой" },
			},
		},
		{
			caseTag: "prepositional",
			english: "prepositional",
			native: "предложный",
			question: "о ком? о чём?",
			cells: {
				ya: { all: "мне", afterPrep: "мне", prepExample: "обо мне" },
				ty: { all: "тебе", afterPrep: "тебе", prepExample: "о тебе" },
				on: { all: "нём", afterPrep: "нём", prepExample: "о нём", highlightAfterPrep: true },
				ona: { all: "ней", afterPrep: "ней", prepExample: "о ней", highlightAfterPrep: true },
				my: { all: "нас", afterPrep: "нас", prepExample: "о нас" },
				vy: { all: "вас", afterPrep: "вас", prepExample: "о вас" },
				oni: { all: "них", afterPrep: "них", prepExample: "о них", highlightAfterPrep: true },
				reflexive: { all: "себе", afterPrep: "себе", prepExample: "о себе" },
			},
		},
	],
	notes: [
		{
			title: "Third person adds н- right after a preposition",
			body: "Use него, неё, нему, ней, ним, них directly after a preposition: без него (genitive), к нему (dative), с ней (instrumental), о них (prepositional).",
		},
		{
			title: "Possessive его, её, их never add н-",
			body: "When его, её, or их means his, her, or their before a noun, it stays unchanged even after a preposition: с её братом, у их друзей.",
		},
		{
			title: "Prepositions add -о before мне and мной",
			body: "Use ко мне (dative), со мной (instrumental), and обо мне (prepositional) to break up the consonant cluster.",
		},
		{
			title: "себя refers back to the subject",
			body: "It has no nominative form and works for any person: Возьми это с собой (instrumental). Он думает только о себе (prepositional).",
		},
	],
};

// Estonian 14-case personal and reflexive pronouns from EKI (Eesti Keele Instituut)
// and .agents/skills/eesti-language/references/adjectives-pronouns-numerals.md §3.
const ESTONIAN_PRONOUN_REFERENCE: PronounReference = {
	languageId: "estonian",
	languageCode: "et",
	intro: "Personal and reflexive pronouns across all fourteen cases. Tap any cell to hear it.",
	hasAfterPrepToggle: false,
	columns: [
		{ id: "mina", label: "mina / ma", english: "I" },
		{ id: "sina", label: "sina / sa", english: "you (sg.)" },
		{ id: "tema", label: "tema / ta", english: "he / she / it" },
		{ id: "meie", label: "meie / me", english: "we" },
		{ id: "teie", label: "teie / te", english: "you (pl. / formal)" },
		{ id: "nemad", label: "nemad / nad", english: "they" },
		{ id: "ise", label: "ise / enda", english: "oneself" },
	],
	rows: [
		{
			caseTag: "nominative",
			english: "nominative",
			native: "nimetav",
			question: "kes? mis?",
			cells: {
				mina: { all: "mina, ma", afterPrep: null },
				sina: { all: "sina, sa", afterPrep: null },
				tema: { all: "tema, ta", afterPrep: null },
				meie: { all: "meie, me", afterPrep: null },
				teie: { all: "teie, te", afterPrep: null },
				nemad: { all: "nemad, nad", afterPrep: null },
				ise: { all: "ise", afterPrep: null },
			},
		},
		{
			caseTag: "genitive",
			english: "genitive",
			native: "omastav",
			question: "kelle? mille?",
			cells: {
				mina: { all: "minu, mu", afterPrep: null },
				sina: { all: "sinu, su", afterPrep: null },
				tema: { all: "tema, ta", afterPrep: null },
				meie: { all: "meie, me", afterPrep: null },
				teie: { all: "teie, te", afterPrep: null },
				nemad: { all: "nende", afterPrep: null },
				ise: { all: "enda, enese", afterPrep: null },
			},
		},
		{
			caseTag: "partitive",
			english: "partitive",
			native: "osastav",
			question: "keda? mida?",
			cells: {
				mina: { all: "mind", afterPrep: null },
				sina: { all: "sind", afterPrep: null },
				tema: { all: "teda", afterPrep: null },
				meie: { all: "meid", afterPrep: null },
				teie: { all: "teid", afterPrep: null },
				nemad: { all: "neid", afterPrep: null },
				ise: { all: "end, ennast", afterPrep: null },
			},
		},
		{
			caseTag: "illative",
			english: "illative",
			native: "sisseütlev",
			question: "kellesse?",
			cells: {
				mina: { all: "minusse", afterPrep: null },
				sina: { all: "sinusse", afterPrep: null },
				tema: { all: "temasse", afterPrep: null },
				meie: { all: "meisse", afterPrep: null },
				teie: { all: "teisse", afterPrep: null },
				nemad: { all: "nendesse, neisse", afterPrep: null },
				ise: { all: "endasse, enesesse", afterPrep: null },
			},
		},
		{
			caseTag: "inessive",
			english: "inessive",
			native: "seesütlev",
			question: "kelles?",
			cells: {
				mina: { all: "minus, mus", afterPrep: null },
				sina: { all: "sinus, sus", afterPrep: null },
				tema: { all: "temas, tas", afterPrep: null },
				meie: { all: "meis", afterPrep: null },
				teie: { all: "teis", afterPrep: null },
				nemad: { all: "nendes, neis", afterPrep: null },
				ise: { all: "endas, eneses", afterPrep: null },
			},
		},
		{
			caseTag: "elative",
			english: "elative",
			native: "seestütlev",
			question: "kellest?",
			cells: {
				mina: { all: "minust, must", afterPrep: null },
				sina: { all: "sinust, sust", afterPrep: null },
				tema: { all: "temast, tast", afterPrep: null },
				meie: { all: "meist", afterPrep: null },
				teie: { all: "teist", afterPrep: null },
				nemad: { all: "nendest, neist", afterPrep: null },
				ise: { all: "endast, enesest", afterPrep: null },
			},
		},
		{
			caseTag: "allative",
			english: "allative",
			native: "alaleütlev",
			question: "kellele?",
			cells: {
				mina: { all: "minule, mulle", afterPrep: null },
				sina: { all: "sinule, sulle", afterPrep: null },
				tema: { all: "temale, talle", afterPrep: null },
				meie: { all: "meile", afterPrep: null },
				teie: { all: "teile", afterPrep: null },
				nemad: { all: "nendele, neile", afterPrep: null },
				ise: { all: "endale, enesele", afterPrep: null },
			},
		},
		{
			caseTag: "adessive",
			english: "adessive",
			native: "alalütlev",
			question: "kellel?",
			cells: {
				mina: { all: "minul, mul", afterPrep: null },
				sina: { all: "sinul, sul", afterPrep: null },
				tema: { all: "temal, tal", afterPrep: null },
				meie: { all: "meil", afterPrep: null },
				teie: { all: "teil", afterPrep: null },
				nemad: { all: "nendel, neil", afterPrep: null },
				ise: { all: "endal, enesel", afterPrep: null },
			},
		},
		{
			caseTag: "ablative",
			english: "ablative",
			native: "alaltütlev",
			question: "kellelt?",
			cells: {
				mina: { all: "minult, mult", afterPrep: null },
				sina: { all: "sinult, sult", afterPrep: null },
				tema: { all: "temalt, talt", afterPrep: null },
				meie: { all: "meilt", afterPrep: null },
				teie: { all: "teilt", afterPrep: null },
				nemad: { all: "nendelt, neilt", afterPrep: null },
				ise: { all: "endalt, eneselt", afterPrep: null },
			},
		},
		{
			caseTag: "translative",
			english: "translative",
			native: "saav",
			question: "kelleks?",
			cells: {
				mina: { all: "minuks", afterPrep: null },
				sina: { all: "sinuks", afterPrep: null },
				tema: { all: "temaks", afterPrep: null },
				meie: { all: "meieks", afterPrep: null },
				teie: { all: "teieks", afterPrep: null },
				nemad: { all: "nendeks, neiks", afterPrep: null },
				ise: { all: "endaks, eneseks", afterPrep: null },
			},
		},
		{
			caseTag: "terminative",
			english: "terminative",
			native: "rajav",
			question: "kelleni?",
			cells: {
				mina: { all: "minuni", afterPrep: null },
				sina: { all: "sinuni", afterPrep: null },
				tema: { all: "temani", afterPrep: null },
				meie: { all: "meieni", afterPrep: null },
				teie: { all: "teieni", afterPrep: null },
				nemad: { all: "nendeni", afterPrep: null },
				ise: { all: "endani, eneseni", afterPrep: null },
			},
		},
		{
			caseTag: "essive",
			english: "essive",
			native: "olev",
			question: "kellena?",
			cells: {
				mina: { all: "minuna", afterPrep: null },
				sina: { all: "sinuna", afterPrep: null },
				tema: { all: "temana", afterPrep: null },
				meie: { all: "meiena", afterPrep: null },
				teie: { all: "teiena", afterPrep: null },
				nemad: { all: "nendena", afterPrep: null },
				ise: { all: "endana, enesena", afterPrep: null },
			},
		},
		{
			caseTag: "abessive",
			english: "abessive",
			native: "ilmaütlev",
			question: "kelleta?",
			cells: {
				mina: { all: "minuta", afterPrep: null },
				sina: { all: "sinuta", afterPrep: null },
				tema: { all: "temata", afterPrep: null },
				meie: { all: "meieta", afterPrep: null },
				teie: { all: "teieta", afterPrep: null },
				nemad: { all: "nendeta", afterPrep: null },
				ise: { all: "endata, eneseta", afterPrep: null },
			},
		},
		{
			caseTag: "comitative",
			english: "comitative",
			native: "kaasaütlev",
			question: "kellega?",
			cells: {
				mina: { all: "minuga", afterPrep: null },
				sina: { all: "sinuga", afterPrep: null },
				tema: { all: "temaga", afterPrep: null },
				meie: { all: "meiega", afterPrep: null },
				teie: { all: "teiega", afterPrep: null },
				nemad: { all: "nendega", afterPrep: null },
				ise: { all: "endaga, enesega", afterPrep: null },
			},
		},
	],
	notes: [
		{
			title: "Full forms carry emphasis",
			body: "Use the full form (mina, minu, minule, minul) for contrast or before a postposition (minu juures, minu jaoks); short forms (ma, mu, mulle, mul) are everyday unstressed forms.",
		},
		{
			title: "Third person has no gender",
			body: "tema / ta covers he, she, and it alike.",
		},
		{
			title: "Adessive expresses possession",
			body: "Estonian has no verb for have: use the adessive plus on, as in Mul on aega (I have time) or Tal on kass (He or she has a cat).",
		},
		{
			title: "Cases 4–14 build on the genitive",
			body: "Add the regular case ending to the genitive stem (minu + -ga = minuga, minu + -st = minust, nende + -ga = nendega).",
		},
	],
};

const PRONOUN_REFERENCES_BY_LANGUAGE: Readonly<Record<string, PronounReference>> = {
	slovak: SLOVAK_PRONOUN_REFERENCE,
	russian: RUSSIAN_PRONOUN_REFERENCE,
	estonian: ESTONIAN_PRONOUN_REFERENCE,
};

export function pronounReferenceFor(languageId: string): PronounReference | null {
	return PRONOUN_REFERENCES_BY_LANGUAGE[languageId] ?? null;
}

const LONG_SYLLABLE = /(?:[áéíóúýôŕĺ]|ia|ie|iu)[^aeiouyáéíóúýäô]*$/i;

function stemEndingsFor(form: string, stems: readonly string[]): string[] {
	const lower = form.toLocaleLowerCase("sk-SK");
	const foldedForm = foldDiacritics(lower);
	const endings: string[] = [];
	for (const stem of stems) {
		if (!stem) continue;
		const foldedStem = foldDiacritics(stem);
		if (foldedForm.startsWith(foldedStem)) {
			const ending = lower.slice(stem.length);
			if (!endings.includes(ending)) endings.push(ending);
		}
	}
	return endings;
}

function nounStems(lemma: string, gender: string | undefined): string[] {
	const lower = lemma.toLocaleLowerCase("sk-SK");
	const stems: string[] = [];
	const push = (candidate: string) => {
		if (candidate.length >= 1 && !stems.includes(candidate)) stems.push(candidate);
	};

	if (gender === "neuter" && lower.endsWith("ie")) {
		push(lower.slice(0, -2));
	} else if (gender === "neuter" && lower.endsWith("um") && lower.length > 3) {
		push(lower.slice(0, -2));
	} else if (/[aoe]$/.test(lower)) {
		push(lower.slice(0, -1));
	} else {
		push(lower);
	}

	const primary = stems[0]!;
	// Fleeting vowel drop before final consonant (pes -> ps-, otec -> otc-, deň -> dň-, pieseň -> piesn-, chrbát -> chrbt-).
	const fleeting = /^(.*?)(?:ie|e|o|á)([^aeiouyáéíóúýäô])$/.exec(primary);
	if (fleeting && fleeting[1]!.length >= 1) {
		push(`${fleeting[1]}${fleeting[2]}`);
	}
	// Diphthong shortening in oblique stem (stôl -> stol-, chlieb -> chleb-, vietor -> vetr-).
	if (primary.includes("ô")) push(primary.replace(/ô(?=[^aeiouyáéíóúýäô]*$)/, "o"));
	if (primary.includes("ie")) {
		const shortened = primary.replace(/ie(?=[^ie]*$)/, "e");
		push(shortened);
		const fleetingShort = /^(.*?)(?:e|o)([^aeiouyáéíóúýäô])$/.exec(shortened);
		if (fleetingShort && fleetingShort[1]!.length >= 1) push(`${fleetingShort[1]}${fleetingShort[2]}`);
	}
	// Consonant palatalization in masculine animate nominative plural (Slovák -> Slováci, Čech -> Česi).
	if (gender === "masculine-animate") {
		if (primary.endsWith("k")) push(`${primary.slice(0, -1)}c`);
		if (primary.endsWith("ch")) push(`${primary.slice(0, -2)}s`);
	}

	return stems;
}

function pickByEnding(
	forms: readonly string[],
	stems: readonly string[],
	wanted: readonly string[],
	exclude?: ReadonlySet<string>,
): string | null {
	for (const target of wanted) {
		for (const form of forms) {
			if (exclude?.has(form)) continue;
			const endings = stemEndingsFor(form, stems);
			if (endings.includes(target)) return form;
		}
	}
	return null;
}

function pickBySuffix(
	forms: readonly string[],
	suffixes: readonly string[],
	exclude?: ReadonlySet<string>,
): string | null {
	for (const suffix of suffixes) {
		for (const form of forms) {
			if (exclude?.has(form)) continue;
			if (form.toLocaleLowerCase("sk-SK").endsWith(suffix)) return form;
		}
	}
	return null;
}

function inferNounGender(lemma: string, forms: readonly string[], gender: string | undefined): string | undefined {
	if (gender) return gender;
	const lower = lemma.toLocaleLowerCase("sk-SK");
	const stems = nounStems(lower, undefined);
	if (lower.endsWith("o") && pickByEnding(forms, stems, ["á", "ám", "ách"])) return "neuter";
	if (lower.endsWith("ie") && pickByEnding(forms, stems, ["ím", "iam", "iach"])) return "neuter";
	if (lower.endsWith("a") && pickByEnding(forms, stems, ["ou"])) return "feminine";
	return undefined;
}

function buildSlovakNounTable(lemma: string, forms: readonly string[], rawGender: string | undefined): DeclensionTable {
	const gender = inferNounGender(lemma, forms, rawGender);
	if (!gender || forms.length === 0) {
		return { kind: "forms", forms: [...forms] };
	}

	const lower = lemma.toLocaleLowerCase("sk-SK");
	const stems = nounStems(lower, gender);
	const sg: Record<AtlasCase, string | null> = { N: lemma, G: null, D: null, A: null, L: null, I: null };
	const pl: Record<AtlasCase, string | null> = { N: null, G: null, D: null, A: null, L: null, I: null };

	if (gender === "masculine-animate") {
		const endsInA = lower.endsWith("a");
		sg.G = pickByEnding(forms, stems, endsInA ? ["u", "a"] : ["a", "u"]);
		sg.D = pickByEnding(forms, stems, ["ovi", "u"]);
		sg.A = sg.G;
		sg.L = pickByEnding(forms, stems, ["ovi", "u", "e", "i"]);
		sg.I = pickByEnding(forms, stems, ["om"]);

		const singularSet = new Set([lemma, sg.G, sg.D, sg.A, sg.L, sg.I].filter((item): item is string => !!item));
		const unmatchedForPlural = forms.filter((form) => !singularSet.has(form));
		const pluralStemMatch = pickByEnding(forms, stems, ["och"]);
		const suppletive = !pluralStemMatch && unmatchedForPlural.length >= 3;

		if (suppletive) {
			pl.N = pickBySuffix(unmatchedForPlural, ["ia", "ovia", "i", "y"]);
			pl.G = pickBySuffix(unmatchedForPlural, ["ov", "í"]);
			pl.D = pickBySuffix(unmatchedForPlural, ["om"]);
			pl.A = pl.G;
			pl.L = pickBySuffix(unmatchedForPlural, ["och"]);
			pl.I = pickBySuffix(unmatchedForPlural, ["mi", "ami"]);
		} else {
			const animalPlural = pickByEnding(forms, stems, ["y"]);
			const personPlural = pickByEnding(forms, stems, ["i", "ia", "ovia"]);
			pl.N = animalPlural ?? personPlural;
			pl.G = pickByEnding(forms, stems, ["ov", "í"]);
			pl.D = pickByEnding(forms, stems, ["om"]);
			pl.A = animalPlural ?? pl.G;
			pl.L = pickByEnding(forms, stems, ["och"]);
			pl.I = pickByEnding(forms, stems, ["mi", "ami"]);
		}
	} else if (gender === "masculine-inanimate") {
		sg.A = lemma;
		sg.G = pickByEnding(forms, stems, ["a", "u"]);
		sg.D = pickByEnding(forms, stems, ["u"]);
		sg.L = pickByEnding(forms, stems, ["i", "e", "u"]);
		sg.I = pickByEnding(forms, stems, ["om"]);
		pl.N = pickByEnding(forms, stems, ["y", "e", "i"]);
		pl.A = pl.N;
		pl.G = pickByEnding(forms, stems, ["ov", "í"]);
		pl.D = pickByEnding(forms, stems, ["om"]);
		pl.L = pickByEnding(forms, stems, ["och"]);
		pl.I = pickByEnding(forms, stems, ["mi", "ami"]);
	} else if (gender === "feminine") {
		if (lower.endsWith("a")) {
			const softA = !!pickByEnding(forms, stems, ["e"]) && !pickByEnding(forms, stems, ["y"]);
			sg.G = pickByEnding(forms, stems, softA ? ["e"] : ["y", "e"]);
			sg.D = pickByEnding(forms, stems, softA ? ["i", "e"] : ["e", "i"]);
			sg.A = pickByEnding(forms, stems, ["u"]);
			sg.L = sg.D;
			sg.I = pickByEnding(forms, stems, ["ou"]);
			pl.N = sg.G;
			pl.A = pl.N;
			pl.D = pickByEnding(forms, stems, ["iam", "ám", "am"]);
			pl.L = pickByEnding(forms, stems, ["iach", "ách", "ach"]);
			pl.I = pickByEnding(forms, stems, ["iami", "ami"]);
			pl.G = pickByEnding(forms, stems, ["í"]);
			if (!pl.G) {
				const used = new Set(
					[lemma, sg.G, sg.D, sg.A, sg.L, sg.I, pl.N, pl.D, pl.L, pl.I].filter((item): item is string => !!item),
				);
				const zeroGenitive = forms.find(
					(form) => !used.has(form) && form.length <= lemma.length && !/[aeiouyáéíóúý]$/i.test(form),
				);
				if (zeroGenitive) pl.G = zeroGenitive;
			}
		} else {
			sg.A = lemma;
			sg.G = pickByEnding(forms, stems, ["e", "i"]);
			sg.D = pickByEnding(forms, stems, ["i"]);
			sg.L = sg.D;
			sg.I = pickByEnding(forms, stems, ["ou"]);
			pl.N = sg.G;
			pl.A = pl.N;
			pl.G = pickByEnding(forms, stems, ["í"]);
			pl.D = pickByEnding(forms, stems, ["iam", "ám", "am"]);
			pl.L = pickByEnding(forms, stems, ["iach", "ách", "ach"]);
			pl.I = pickByEnding(forms, stems, ["iami", "ami"]);
		}
	} else if (gender === "neuter") {
		sg.A = lemma;
		const dievcaStems = [lower];
		const isDievca = !!pickByEnding(forms, dievcaStems, ["ťa"]);
		if (isDievca) {
			sg.G = pickByEnding(forms, dievcaStems, ["ťa"]);
			sg.D = pickByEnding(forms, dievcaStems, ["ťu"]);
			sg.L = pickByEnding(forms, dievcaStems, ["ti"]);
			sg.I = pickByEnding(forms, dievcaStems, ["ťom"]);
			const pluralSet = new Set([lemma, sg.G, sg.D, sg.L, sg.I].filter((item): item is string => !!item));
			const suppletive = !pickByEnding(forms, dievcaStems, ["tách"]);
			if (suppletive) {
				const rest = forms.filter((form) => !pluralSet.has(form));
				pl.N = pickBySuffix(rest, ["i", "á"]);
				pl.A = pl.N;
				pl.G = pickBySuffix(rest, ["í"]);
				pl.D = pickBySuffix(rest, ["om", "ám", "am"]);
				pl.L = pickBySuffix(rest, ["och", "ách", "ach"]);
				pl.I = pickBySuffix(rest, ["mi", "ami"]);
			} else {
				pl.N = pickByEnding(forms, dievcaStems, ["tá", "ta"]);
				pl.A = pl.N;
				pl.G = pickByEnding(forms, dievcaStems, ["t"]);
				pl.D = pickByEnding(forms, dievcaStems, ["tám", "tam"]);
				pl.L = pickByEnding(forms, dievcaStems, ["tách", "tach"]);
				pl.I = pickByEnding(forms, dievcaStems, ["tami"]);
			}
		} else if (lower.endsWith("ie")) {
			sg.G = pickByEnding(forms, stems, ["ia"]);
			sg.D = pickByEnding(forms, stems, ["iu"]);
			sg.L = pickByEnding(forms, stems, ["í"]);
			sg.I = pickByEnding(forms, stems, ["ím"]);
			pl.N = sg.G;
			pl.A = pl.N;
			pl.G = pickByEnding(forms, stems, ["í"]);
			pl.D = pickByEnding(forms, stems, ["iam"]);
			pl.L = pickByEnding(forms, stems, ["iach"]);
			pl.I = pickByEnding(forms, stems, ["iami"]);
		} else {
			sg.G = pickByEnding(forms, stems, ["a"]);
			sg.D = pickByEnding(forms, stems, ["u"]);
			sg.L = pickByEnding(forms, stems, ["e", "i", "u"]);
			sg.I = pickByEnding(forms, stems, ["om"]);
			const singularSet = new Set([lemma, sg.G, sg.D, sg.L, sg.I].filter((item): item is string => !!item));
			const rest = forms.filter((form) => !singularSet.has(form));
			const hasRegularPlural = !!pickByEnding(forms, stems, ["iach", "ách", "ach"]);
			if (!hasRegularPlural && rest.length >= 3 && pickBySuffix(rest, ["iach", "ách", "ach", "och"])) {
				pl.N = pickBySuffix(rest, ["i", "á", "ia"]);
				pl.A = pl.N;
				pl.G = pickBySuffix(rest, ["í"]);
				pl.D = pickBySuffix(rest, ["iam", "ám", "am", "om"]);
				pl.L = pickBySuffix(rest, ["iach", "ách", "ach", "och"]);
				pl.I = pickBySuffix(rest, ["ami", "mi"]);
			} else {
				const longStem = LONG_SYLLABLE.test(stems[0]!);
				pl.N = pickByEnding(forms, stems, longStem ? ["ia", "á", "a"] : ["á", "ia"]);
				pl.A = pl.N;
				pl.D = pickByEnding(forms, stems, ["iam", "ám", "am"]);
				pl.L = pickByEnding(forms, stems, ["iach", "ách", "ach"]);
				pl.I = pickByEnding(forms, stems, ["iami", "ami"]);
				pl.G = pickByEnding(forms, stems, ["í"]);
				if (!pl.G) {
					const used = new Set(
						[lemma, sg.G, sg.D, sg.A, sg.L, sg.I, pl.N, pl.D, pl.L, pl.I].filter((item): item is string => !!item),
					);
					const zeroGenitive = forms.find(
						(form) => !used.has(form) && form.length <= lemma.length && !/[aeiouyáéíóúý]$/i.test(form),
					);
					if (zeroGenitive) pl.G = zeroGenitive;
				}
			}
		}
	}

	const slotted = new Set<string>([lemma]);
	for (const row of ATLAS_CASES) {
		if (sg[row.case]) slotted.add(sg[row.case]!);
		if (pl[row.case]) slotted.add(pl[row.case]!);
	}
	const otherForms = forms.filter((form) => !slotted.has(form));
	const filledCount = ATLAS_CASES.reduce((total, row) => total + (sg[row.case] ? 1 : 0) + (pl[row.case] ? 1 : 0), 0);
	if (filledCount <= 2) return { kind: "forms", forms: [...forms] };

	return {
		kind: "noun",
		source: "forms",
		rows: ATLAS_CASES.map((row) => ({
			caseTag: ATLAS_TO_TAG[row.case],
			english: row.english,
			native: row.slovak,
			singular: sg[row.case],
			plural: pl[row.case],
		})),
		otherForms,
	};
}

function buildSlovakAdjectiveTable(lemma: string, forms: readonly string[]): DeclensionTable {
	const lower = lemma.toLocaleLowerCase("sk-SK");
	const folded = foldDiacritics(lower);
	if (!/[yi]$/.test(folded) || forms.length === 0) {
		return { kind: "forms", forms: [...forms] };
	}
	const soft = folded.endsWith("i");
	const stem = lower.slice(0, -1);
	const stems = [stem];
	const allForms = [lemma, ...forms];

	const pick = (...endings: string[]) => pickByEnding(allForms, stems, endings);

	const femNom = pick(...(soft ? ["ia"] : ["á", "a"]));
	const neutNom = pick(...(soft ? ["ie"] : ["é", "e"]));
	const mascPersPl = pick("í", "i");
	const genMasc = pick(...(soft ? ["ieho"] : ["ého", "eho"]));
	const datMasc = pick(...(soft ? ["iemu"] : ["ému", "emu"]));
	const locMasc = pick("om");
	const insMasc = pick(...(soft ? ["ím", "im"] : ["ým", "ym"]));
	const femAcc = pick(...(soft ? ["iu"] : ["ú", "u"]));
	const femOblique = pick("ej");
	const femIns = pick("ou");
	const genPl = pick(...(soft ? ["ích", "ich"] : ["ých", "ych"]));
	const insPl = pick(...(soft ? ["ími", "imi"] : ["ými", "ymi"]));

	const rows: AdjectiveDeclensionRow[] = [
		{
			caseTag: "nominative",
			english: "nominative",
			native: "menný",
			masculine: lemma,
			feminine: femNom,
			neuter: neutNom,
			plural: mascPersPl && neutNom ? `${mascPersPl} / ${neutNom}` : (mascPersPl ?? neutNom),
		},
		{
			caseTag: "genitive",
			english: "genitive",
			native: "genitív",
			masculine: genMasc,
			feminine: femOblique,
			neuter: genMasc,
			plural: genPl,
		},
		{
			caseTag: "dative",
			english: "dative",
			native: "datív",
			masculine: datMasc,
			feminine: femOblique,
			neuter: datMasc,
			plural: insMasc,
		},
		{
			caseTag: "accusative",
			english: "accusative",
			native: "akuzatív",
			masculine: genMasc ? `${genMasc} / ${lemma}` : lemma,
			feminine: femAcc,
			neuter: neutNom,
			plural: genPl && neutNom ? `${genPl} / ${neutNom}` : (genPl ?? neutNom),
		},
		{
			caseTag: "locative",
			english: "locative",
			native: "lokál",
			masculine: locMasc,
			feminine: femOblique,
			neuter: locMasc,
			plural: genPl,
		},
		{
			caseTag: "instrumental",
			english: "instrumental",
			native: "inštrumentál",
			masculine: insMasc,
			feminine: femIns,
			neuter: insMasc,
			plural: insPl,
		},
	];

	const slotted = new Set<string>(
		[
			lemma,
			femNom,
			neutNom,
			mascPersPl,
			genMasc,
			datMasc,
			locMasc,
			insMasc,
			femAcc,
			femOblique,
			femIns,
			genPl,
			insPl,
		].filter((item): item is string => !!item),
	);
	if (slotted.size <= 3) return { kind: "forms", forms: [...forms] };

	return {
		kind: "adjective",
		rows,
		otherForms: forms.filter((form) => !slotted.has(form)),
	};
}

function buildTaggedAdjectiveTable(
	lemma: string,
	forms: readonly string[],
	formTags: Readonly<Record<string, string[]>>,
	course: Pick<Course, "cases"> | null | undefined,
): DeclensionTable | null {
	const nativeByCase = new Map((course?.cases ?? []).map((item) => [item.tag, item.native]));
	const order = course?.cases?.length
		? [
				...course.cases.map((item) => item.tag),
				...CASE_ORDER.filter((tag) => !course.cases!.some((courseCase) => courseCase.tag === tag)),
			]
		: [...CASE_ORDER];

	const cells = new Map<string, { masculine: string[]; feminine: string[]; neuter: string[]; plural: string[] }>();
	const slotted = new Set<string>();
	let sawGender = false;

	for (const [form, tags] of Object.entries(formTags)) {
		for (const tag of tags) {
			const parts = tag.split(" ");
			const caseTag = parts.find((part) => CASE_ORDER.includes(part as (typeof CASE_ORDER)[number]));
			if (!caseTag) continue;
			const isPlural = parts.includes("plural");
			const gender = parts.find((part) => part === "masculine" || part === "feminine" || part === "neuter");
			if (!isPlural && !gender) continue;
			const row = cells.get(caseTag) ?? { masculine: [], feminine: [], neuter: [], plural: [] };
			if (isPlural) {
				if (!row.plural.includes(form)) row.plural.push(form);
			} else if (gender) {
				sawGender = true;
				if (!row[gender].includes(form)) row[gender].push(form);
			}
			cells.set(caseTag, row);
			slotted.add(form);
		}
	}

	if (!sawGender || cells.size < 2) return null;

	const rows: AdjectiveDeclensionRow[] = order
		.filter((caseTag) => cells.has(caseTag))
		.map((caseTag) => {
			const row = cells.get(caseTag)!;
			return {
				caseTag,
				english: caseTag,
				native: nativeByCase.get(caseTag) ?? "",
				masculine: row.masculine.join(" / ") || null,
				feminine: row.feminine.join(" / ") || null,
				neuter: row.neuter.join(" / ") || null,
				plural: row.plural.join(" / ") || null,
			};
		});

	const otherForms = forms.filter((form) => form !== lemma && !slotted.has(form));
	return { kind: "adjective", rows, otherForms };
}

function buildTaggedCaseTable(
	lemma: string,
	forms: readonly string[],
	formTags: Readonly<Record<string, string[]>>,
	course: Pick<Course, "cases"> | null | undefined,
): DeclensionTable | null {
	const nativeByCase = new Map((course?.cases ?? []).map((item) => [item.tag, item.native]));
	const order = course?.cases?.length
		? [
				...course.cases.map((item) => item.tag),
				...CASE_ORDER.filter((tag) => !course.cases!.some((c) => c.tag === tag)),
			]
		: [...CASE_ORDER];

	const cells = new Map<string, { singular: string[]; plural: string[] }>();
	const slotted = new Set<string>();

	for (const [form, tags] of Object.entries(formTags)) {
		for (const tag of tags) {
			const parts = tag.split(" ");
			const caseTag = parts.find((part) => CASE_ORDER.includes(part as (typeof CASE_ORDER)[number]));
			const number = parts.find((part): part is "singular" | "plural" => part === "singular" || part === "plural");
			if (!caseTag || !number) continue;
			const row = cells.get(caseTag) ?? { singular: [], plural: [] };
			if (!row[number].includes(form)) row[number].push(form);
			cells.set(caseTag, row);
			slotted.add(form);
		}
	}

	if (cells.size < 2) return null;

	const rows: NounDeclensionRow[] = order
		.filter((caseTag) => cells.has(caseTag))
		.map((caseTag) => {
			const row = cells.get(caseTag)!;
			return {
				caseTag,
				english: caseTag,
				native: nativeByCase.get(caseTag) ?? "",
				singular: row.singular.join(" / ") || null,
				plural: row.plural.join(" / ") || null,
			};
		});

	const otherForms = forms.filter((form) => form !== lemma && !slotted.has(form));
	return { kind: "noun", source: "tags", rows, otherForms };
}

const VERB_PERSON_HINTS: Readonly<
	Record<string, readonly [readonly [string, string], readonly [string, string], readonly [string, string]]>
> = {
	slovak: [
		["ja", "my"],
		["ty", "vy"],
		["on / ona", "oni / ony"],
	],
	russian: [
		["я", "мы"],
		["ты", "вы"],
		["он / она", "они"],
	],
	estonian: [
		["mina", "meie"],
		["sina", "teie"],
		["tema", "nemad"],
	],
};

const NON_FINITE_VERB_TAGS = new Set([
	"participle",
	"gerund",
	"adverbial",
	"supine",
	"infinitive",
	"connegative",
	"impersonal",
	"passive",
	"conditional",
	"subjunctive",
	"quotative",
	"jussive",
	"short-form",
]);

function verbPersonHints(
	languageId?: string,
): readonly [readonly [string, string], readonly [string, string], readonly [string, string]] {
	return (
		VERB_PERSON_HINTS[languageId ?? ""] ?? [
			["I", "we"],
			["you", "you (pl.)"],
			["he / she / it", "they"],
		]
	);
}

function isSlovakPastQuartet(forms: readonly string[], start: number): boolean {
	const masculine = forms[start];
	const feminine = forms[start + 1];
	const neuter = forms[start + 2];
	const plural = forms[start + 3];
	return (
		!!masculine &&
		!!feminine &&
		!!neuter &&
		!!plural &&
		masculine.endsWith("l") &&
		feminine.endsWith("la") &&
		neuter.endsWith("lo") &&
		plural.endsWith("li")
	);
}

function slovakPersonRows(slice: readonly string[]): VerbPersonRow[] {
	const hints = verbPersonHints("slovak");
	return [
		{
			person: "1st",
			singularHint: hints[0][0],
			pluralHint: hints[0][1],
			singular: slice[0] ?? null,
			plural: slice[3] ?? null,
		},
		{
			person: "2nd",
			singularHint: hints[1][0],
			pluralHint: hints[1][1],
			singular: slice[1] ?? null,
			plural: slice[4] ?? null,
		},
		{
			person: "3rd",
			singularHint: hints[2][0],
			pluralHint: hints[2][1],
			singular: slice[2] ?? null,
			plural: slice[5] ?? null,
		},
	];
}

function buildSlovakVerbTable(forms: readonly string[]): DeclensionTable {
	if (forms.length === 10 && isSlovakPastQuartet(forms, 6)) {
		return {
			kind: "verb",
			tenses: [{ id: "non-past", label: "Present / future", rows: slovakPersonRows(forms.slice(0, 6)) }],
			pastGendered: { masculine: forms[6]!, feminine: forms[7]!, neuter: forms[8]!, plural: forms[9]! },
			imperative: null,
			otherForms: [],
		};
	}

	if (forms.length === 12 && isSlovakPastQuartet(forms, 8)) {
		return {
			kind: "verb",
			tenses: [{ id: "non-past", label: "Present / future", rows: slovakPersonRows(forms.slice(0, 6)) }],
			pastGendered: { masculine: forms[8]!, feminine: forms[9]!, neuter: forms[10]!, plural: forms[11]! },
			imperative: { singular: forms[6]!, plural: forms[7]! },
			otherForms: [],
		};
	}

	if (forms.length === 12 && isSlovakPastQuartet(forms, 6)) {
		return {
			kind: "verb",
			tenses: [{ id: "non-past", label: "Present / future", rows: slovakPersonRows(forms.slice(0, 6)) }],
			pastGendered: { masculine: forms[6]!, feminine: forms[7]!, neuter: forms[8]!, plural: forms[9]! },
			imperative: null,
			otherForms: forms.slice(10),
		};
	}

	if (forms.length === 16 && isSlovakPastQuartet(forms, 6)) {
		return {
			kind: "verb",
			tenses: [
				{ id: "present", label: "Present", rows: slovakPersonRows(forms.slice(0, 6)) },
				{ id: "future", label: "Future", rows: slovakPersonRows(forms.slice(10, 16)) },
			],
			pastGendered: { masculine: forms[6]!, feminine: forms[7]!, neuter: forms[8]!, plural: forms[9]! },
			imperative: null,
			otherForms: [],
		};
	}

	return { kind: "forms", forms: [...forms] };
}

function buildTaggedVerbTable(
	lemma: string,
	forms: readonly string[],
	formTags: Readonly<Record<string, string[]>>,
	languageId?: string,
): DeclensionTable | null {
	type PersonBucket = Record<"1st" | "2nd" | "3rd", { singular: string[]; plural: string[] }>;
	const emptyBucket = (): PersonBucket => ({
		"1st": { singular: [], plural: [] },
		"2nd": { singular: [], plural: [] },
		"3rd": { singular: [], plural: [] },
	});
	const present = emptyBucket();
	const future = emptyBucket();
	const pastPerson = emptyBucket();
	const pastGendered = {
		masculine: [] as string[],
		feminine: [] as string[],
		neuter: [] as string[],
		plural: [] as string[],
	};
	const imperative = { singular: [] as string[], plural: [] as string[] };
	const slotted = new Set<string>();
	let filledSlots = 0;

	const pushUnique = (list: string[], value: string) => {
		if (!list.includes(value)) {
			if (list.length === 0) filledSlots++;
			list.push(value);
		}
	};

	for (const [form, tags] of Object.entries(formTags)) {
		for (const tag of tags) {
			const parts = tag.split(" ");
			if (parts.some((part) => NON_FINITE_VERB_TAGS.has(part))) continue;
			const person: "1st" | "2nd" | "3rd" | null = parts.includes("first-person")
				? "1st"
				: parts.includes("second-person")
					? "2nd"
					: parts.includes("third-person")
						? "3rd"
						: null;
			const number: "singular" | "plural" | null = parts.includes("singular")
				? "singular"
				: parts.includes("plural")
					? "plural"
					: null;

			if (parts.includes("imperative")) {
				if (person === "2nd" && number) {
					pushUnique(imperative[number], form);
					slotted.add(form);
				}
				continue;
			}

			if (parts.includes("past")) {
				if (person && number) {
					pushUnique(pastPerson[person][number], form);
					slotted.add(form);
				} else {
					const gender = parts.find((part) => part === "masculine" || part === "feminine" || part === "neuter");
					if (number === "plural") {
						pushUnique(pastGendered.plural, form);
						slotted.add(form);
					} else if (gender) {
						pushUnique(pastGendered[gender], form);
						slotted.add(form);
					}
				}
				continue;
			}

			if (parts.includes("future") && person && number) {
				pushUnique(future[person][number], form);
				slotted.add(form);
				continue;
			}

			if (parts.includes("present") && person && number) {
				pushUnique(present[person][number], form);
				slotted.add(form);
			}
		}
	}

	if (filledSlots < 2) return null;

	const hints = verbPersonHints(languageId);
	const toSection = (id: string, label: string, bucket: PersonBucket): VerbTenseSection | null => {
		const hasAny = (["1st", "2nd", "3rd"] as const).some(
			(person) => bucket[person].singular.length > 0 || bucket[person].plural.length > 0,
		);
		if (!hasAny) return null;
		return {
			id,
			label,
			rows: (["1st", "2nd", "3rd"] as const).map((person, index) => ({
				person,
				singularHint: hints[index]![0],
				pluralHint: hints[index]![1],
				singular: bucket[person].singular.join(" / ") || null,
				plural: bucket[person].plural.join(" / ") || null,
			})),
		};
	};

	const tenses = [
		toSection("present", "Present", present),
		toSection("future", "Future", future),
		toSection("past", "Past", pastPerson),
	].filter((section): section is VerbTenseSection => section !== null);

	const hasPastGendered =
		pastGendered.masculine.length > 0 ||
		pastGendered.feminine.length > 0 ||
		pastGendered.neuter.length > 0 ||
		pastGendered.plural.length > 0;
	const hasImperative = imperative.singular.length > 0 || imperative.plural.length > 0;

	return {
		kind: "verb",
		tenses,
		pastGendered: hasPastGendered
			? {
					masculine: pastGendered.masculine.join(" / ") || null,
					feminine: pastGendered.feminine.join(" / ") || null,
					neuter: pastGendered.neuter.join(" / ") || null,
					plural: pastGendered.plural.join(" / ") || null,
				}
			: null,
		imperative: hasImperative
			? {
					singular: imperative.singular.join(" / ") || null,
					plural: imperative.plural.join(" / ") || null,
				}
			: null,
		otherForms: forms.filter((form) => form !== lemma && !slotted.has(form)),
	};
}

export function buildDeclensionTable(
	entry: Pick<LexiconEntry, "lemma" | "sk" | "cat" | "pos" | "gender" | "forms" | "formTags" | "declension">,
	options: { languageId?: string; course?: Pick<Course, "cases"> | null } = {},
): DeclensionTable {
	const lemma = entry.lemma ?? entry.sk ?? "";
	const forms = entry.forms ?? [];

	if (entry.declension && entry.declension.singular.length === 6 && entry.declension.plural.length === 6) {
		const slotted = new Set([...entry.declension.singular, ...entry.declension.plural]);
		return {
			kind: "noun",
			source: "lexicon",
			rows: ATLAS_CASES.map((row, index) => ({
				caseTag: ATLAS_TO_TAG[row.case],
				english: row.english,
				native: row.slovak,
				singular: entry.declension!.singular[index] ?? null,
				plural: entry.declension!.plural[index] ?? null,
			})),
			otherForms: forms.filter((form) => !slotted.has(form)),
		};
	}

	if (entry.formTags && Object.keys(entry.formTags).length > 0) {
		const isVerb = entry.pos?.toLowerCase() === "verb" || entry.cat === "Verbs";
		if (isVerb) {
			const taggedVerb = buildTaggedVerbTable(lemma, forms, entry.formTags, options.languageId);
			if (taggedVerb) return taggedVerb;
		}
		const isAdjective = entry.pos?.toLowerCase() === "adjective" || entry.cat === "Adjectives";
		if (isAdjective) {
			const taggedAdjective = buildTaggedAdjectiveTable(lemma, forms, entry.formTags, options.course);
			if (taggedAdjective) return taggedAdjective;
		}
		const tagged = buildTaggedCaseTable(lemma, forms, entry.formTags, options.course);
		if (tagged) return tagged;
	}

	if (!options.languageId || options.languageId === "slovak") {
		const pos = entry.pos?.toLowerCase();
		if (pos === "verb") return buildSlovakVerbTable(forms);
		if (pos === "adjective") return buildSlovakAdjectiveTable(lemma, forms);
		if (pos === "noun" || (!pos && entry.gender) || (!pos && forms.length > 0)) {
			return buildSlovakNounTable(lemma, forms, entry.gender);
		}
	}

	return { kind: "forms", forms: [...forms] };
}

export function buildLexiconPronounReference(
	languageId: string,
	languageCode: string,
	entries: readonly LexiconEntry[],
	course: Pick<Course, "cases"> | null | undefined,
): PronounReference | null {
	const pronouns = entries
		.filter(
			(entry) =>
				(entry.pos?.toLowerCase() === "pronoun" || entry.cat === "Pronouns") &&
				entry.formTags &&
				Object.keys(entry.formTags).length > 0,
		)
		.sort((left, right) => (left.rank ?? 99999) - (right.rank ?? 99999))
		.slice(0, 8);
	if (pronouns.length < 3) return null;

	const nativeByCase = new Map((course?.cases ?? []).map((item) => [item.tag, item.native]));
	const seenCases = new Set<string>();
	const byPronoun = new Map<string, Map<string, string[]>>();

	for (const entry of pronouns) {
		const caseMap = new Map<string, string[]>();
		for (const [form, tags] of Object.entries(entry.formTags ?? {})) {
			for (const tag of tags) {
				const caseTag = tag.split(" ").find((part) => CASE_ORDER.includes(part as (typeof CASE_ORDER)[number]));
				if (!caseTag) continue;
				seenCases.add(caseTag);
				const list = caseMap.get(caseTag) ?? [];
				if (!list.includes(form)) list.push(form);
				caseMap.set(caseTag, list);
			}
		}
		if (caseMap.size > 0) byPronoun.set(entry.slug, caseMap);
	}

	const selected = pronouns.filter((entry) => byPronoun.has(entry.slug));
	if (selected.length < 3 || seenCases.size < 2) return null;

	const order = course?.cases?.length
		? [
				...course.cases.map((item) => item.tag),
				...CASE_ORDER.filter((tag) => !course.cases!.some((c) => c.tag === tag)),
			]
		: [...CASE_ORDER];

	return {
		languageId,
		languageCode,
		intro: "Pronoun forms from this language's dictionary. Tap any cell to hear it.",
		hasAfterPrepToggle: false,
		columns: selected.map((entry) => ({
			id: entry.slug,
			label: entry.lemma ?? entry.sk ?? entry.slug,
			english: entry.en.split(/[;,]/)[0]?.trim() ?? "",
		})),
		rows: order
			.filter((caseTag) => seenCases.has(caseTag))
			.map((caseTag) => ({
				caseTag,
				english: caseTag,
				native: nativeByCase.get(caseTag) ?? "",
				question: "",
				cells: Object.fromEntries(
					selected.map((entry) => {
						const forms = byPronoun.get(entry.slug)?.get(caseTag) ?? [];
						return [entry.slug, { all: forms.length > 0 ? forms.join(", ") : "—", afterPrep: null }];
					}),
				),
			})),
		notes: [],
	};
}
