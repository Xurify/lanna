import { entryLemma, exampleText, type LexiconEntry, type LexiconExample } from "./review.ts";
import { compareAnswer, foldDiacritics, knownVariants, normalizeAnswer, type AnswerVerdict } from "./language.ts";
import { meaningKey } from "./meaning-key.ts";
import { cellsOf, numberByEnding, numberIn, type CaseName, type Declension } from "./form-cells.ts";
import { genderColumn, type AtlasGender } from "./grammar.ts";
import { WORD_CLUSTERS, WORD_CLUSTER_IDS, type WordClusterId } from "./word-clusters.ts";
import {
	cardsWithoutOtherSentences,
	sentenceKey,
	wordCardOf,
	type WordCard,
	type WordCardExample,
} from "./word-card.ts";
import { pictureFor } from "./word-pictures.ts";
import { verbPatterns, type VerbPattern } from "./verb-pattern.ts";
import { chapterPairs, pairMembers, pairsWithSentences, type PairDef, type PairSentence } from "./pairs.ts";
import {
	activeCourse,
	courseUnitsFor,
	filledTags,
	perCourse,
	sameCellForms,
	type Course,
	type CourseUnit,
} from "./course.ts";

export const GRAMMAR_UNIT_IDS = [
	"words",
	"present",
	"acc-fem",
	"loc",
	"acc-people",
	"gen",
	"ins",
	"adj",
	"past",
	"dat",
	"modal-inf",
	"kam-kde",
	"present-ujem",
	"present-em",
	"plural",
	"numbers",
	"cond",
	"core-verbs",
	"motion",
	"clitics",
	"adj-cases",
	"cases-mix",
	"verbs-mix",
] as const;

export const BAND_UNIT_IDS = [
	"words-300",
	"words-600",
	"words-1000",
	"words-1500",
	"words-2000",
	"words-3000",
] as const;

export const PAIR_UNIT_IDS = [
	"pairs-hello",
	"pairs-cafe",
	"pairs-town",
	"pairs-family",
	"pairs-everyday",
	"pairs-yesterday",
	"pairs-health",
	"pairs-shopping",
	"pairs-plans",
	"pairs-moving",
	"pairs-people",
	"pairs-work",
	"pairs-stories",
	"pairs-opinions",
	"pairs-offices",
	"pairs-world",
	"pairs-nuance",
	"pairs-register",
	"pairs-media",
] as const;

export type UnitId =
	| (typeof GRAMMAR_UNIT_IDS)[number]
	| (typeof BAND_UNIT_IDS)[number]
	| (typeof PAIR_UNIT_IDS)[number]
	| WordClusterId;

export type UnitKind = "grammar" | "words" | "pairs";

interface UnitInfo {
	id: UnitId;
	title: string;
	tagline: string;
	rule: string;
	glyph: string;
	node?: string;
	bridge?: string;
	kind?: UnitKind;
	lemmas?: readonly string[];
	band?: readonly [number, number];
	union?: readonly UnitId[];
	repeat?: boolean;
	slovakTerm?: string;
	grammarTerm?: string;
	pattern?: "build";
	match?: Pick<
		CourseUnit,
		"cat" | "tags" | "variants" | "after" | "notAfter" | "skipForms" | "lemmas" | "notWith" | "distinct"
	>;
}

const WORD_RULE = "Learn the word with its sentence: the sentence is what you will hear.";

const CLUSTER_UNITS: UnitInfo[] = WORD_CLUSTER_IDS.map((id) => {
	const c = WORD_CLUSTERS[id];
	return {
		id,
		kind: "words",
		title: `Words: ${c.title}`,
		tagline: c.tagline,
		glyph: c.glyph,
		rule: WORD_RULE,
		node: `n_seed_${id.replace(/-/g, "_")}`,
		lemmas: c.lemmas,
		repeat: true,
		slovakTerm: "Tematická slovná zásoba",
		grammarTerm: "Vocabulary cluster",
	};
});

const BAND_DEFS: Array<[UnitId, readonly [number, number], string, string]> = [
	["words-300", [150, 300], "Words: the next 300", "The commonest words after the first 150"],
	["words-600", [300, 600], "Words: up to 600", "Everyday words you will meet daily"],
	["words-1000", [600, 1000], "Words: up to 1,000", "Enough for most conversations"],
	["words-1500", [1000, 1500], "Words: up to 1,500", "The words of simple news and stories"],
	["words-2000", [1500, 2000], "Words: up to 2,000", "Opinions, work, feelings in detail"],
	["words-3000", [2000, 3000], "Words: up to 3,000", "Toward reading anything"],
];
const BAND_UNITS: UnitInfo[] = BAND_DEFS.map(([id, band, title, tagline]) => ({
	id,
	band,
	title,
	tagline,
	kind: "words",
	glyph: "book-open",
	rule: WORD_RULE,
	slovakTerm: "Frekvenčná slovná zásoba",
	grammarTerm: "Frequency band",
}));

const PAIR_UNITS: UnitInfo[] = PAIR_UNIT_IDS.map((id) => ({
	id,
	kind: "pairs" as const,
	title: "Dvojičky",
	tagline: chapterPairs(id.slice("pairs-".length))
		.map((p) => `${p.a} / ${p.b}`)
		.join(" · "),
	glyph: "git-compare",
	rule: "Read the sentence and pick the twin it really uses — which of the two words fits.",
	repeat: true,
	slovakTerm: "Dvojičky",
	grammarTerm: "Confusing pairs",
}));

export const lessonLanguage = (): string => activeCourse()?.code ?? "sk";

export const lessonsHaveBridges = (): boolean => !activeCourse();

const SLOVAK_UNITS: UnitInfo[] = [
	{
		id: "words",
		kind: "words",
		title: "First words",
		tagline: "Everyday words in real sentences",
		glyph: "book",
		rule: WORD_RULE,
		slovakTerm: "Základná slovná zásoba",
		grammarTerm: "Core vocabulary",
	},
	{
		id: "present",
		title: "I, you, we",
		tagline: "Verbs in the present: -ám, -ím",
		glyph: "users",
		rule: "Present endings: ja -m, ty -š, on/ona -, my -me, vy -te, oni -ú/-ia/-jú.",
		node: "n_seed_v_present",
		bridge: "Like Estonian: my robíme ≈ me teeme, vy robíte ≈ te teete. Ja robím ≈ ma teen.",
		slovakTerm: "Prítomný čas",
		grammarTerm: "Present tense",
	},
	{
		id: "acc-fem",
		title: "Objects: -a → -u",
		tagline: "What you have, see, drink",
		glyph: "coffee",
		rule: "A feminine noun in -a takes -u as the direct object: Pijem kávu. Mám sestru.",
		node: "n_seed_acc_fem",
		bridge: "The object case, like Estonian osastav: Pijem kávu ≈ Joon kohvi.",
		slovakTerm: "Akuzatív (ženský rod)",
		grammarTerm: "Feminine accusative",
	},
	{
		id: "loc",
		title: "Where? v, na, o",
		tagline: "Kde? The locative",
		glyph: "map-pin",
		rule: "After v / na / o / po / pri for place or topic, the noun takes the locative: v meste, na stole, o škole.",
		node: "n_seed_loc",
		bridge: "Like the Estonian place cases: v meste ≈ linnas (seesütlev), na stole ≈ laual (alalütlev).",
		slovakTerm: "Lokál",
		grammarTerm: "Locative case",
	},
	{
		id: "acc-people",
		title: "People and animals as objects",
		tagline: "Vidím brata",
		glyph: "user-round",
		rule: "A masculine person or animal as the object takes -a: Mám brata. Vidím psa. Poznáš učiteľa?",
		node: "n_seed_acc_anim",
		bridge: "A masculine person or animal as the object, like osastav: Vidím brata ≈ Näen venda.",
		slovakTerm: "Akuzatív (životný)",
		grammarTerm: "Animate masculine accusative",
	},
	{
		id: "gen",
		title: "From, to, without",
		tagline: "do, z, od, bez + genitive",
		glyph: "door-open",
		rule: "do / z / od / bez / u / okolo take the genitive: do školy, z práce, bez cukru.",
		node: "n_seed_gen",
		bridge: "do školy ≈ kooli (sisseütlev), zo školy ≈ koolist (seestütlev), bez cukru ≈ suhkruta (ilmaütlev).",
		slovakTerm: "Genitív",
		grammarTerm: "Genitive case",
	},
	{
		id: "ins",
		title: "With: s, pred, za",
		tagline: "The instrumental",
		glyph: "handshake",
		rule: "s / pred / za / nad / pod / medzi (for place) take the instrumental: s kamarátom, pred domom, so sestrou.",
		node: "n_seed_ins",
		bridge: "Like Estonian kaasaütlev -ga: s kamarátom ≈ sõbraga, autobusom ≈ bussiga.",
		slovakTerm: "Inštrumentál",
		grammarTerm: "Instrumental case",
	},
	{
		id: "adj",
		title: "Describing words",
		tagline: "Adjectives agree: -ý, -á, -é",
		glyph: "palette",
		rule: "The adjective copies the noun's gender and number: nový dom, nová kniha, nové mesto, noví ľudia.",
		node: "n_seed_adj_agree",
		bridge: "Adjectives agree, as in Estonian: nová kniha → nové knihy ≈ uus raamat → uued raamatud.",
		slovakTerm: "Adjektíva",
		grammarTerm: "Adjective agreement",
	},
	{
		id: "past",
		title: "What happened",
		tagline: "Past tense: -l, -la, -lo, -li",
		glyph: "history",
		rule: "Past tense = -l / -la / -lo / -li by the subject's gender and number, plus som/si for I/you: Robil som. Robila si.",
		node: "n_seed_v_past",
		bridge:
			"Built like the Estonian perfect: an -l form plus 'be' (robil som ~ olen teinud), with som/si only for I and you.",
		slovakTerm: "Minulý čas",
		grammarTerm: "Past tense",
	},
	{
		id: "dat",
		title: "To and for: k",
		tagline: "k, proti, vďaka + dative",
		glyph: "gift",
		rule: "k / ku / proti / vďaka / kvôli take the dative: k bratovi, ku škole, vďaka mame.",
		node: "n_seed_dat",
		bridge: "Like Estonian alaleütlev -le: k bratovi ≈ vennale, dal som mame ≈ andsin emale.",
		slovakTerm: "Datív",
		grammarTerm: "Dative case",
	},
	{
		id: "modal-inf",
		title: "Want, can, must + verb",
		tagline: "chcem ísť, musím pracovať",
		glyph: "key",
		rule: "After chcieť, môcť, musieť, vedieť, smieť (and budem) the second verb stays in the infinitive -ť: Chcem ísť. Musím pracovať.",
		node: "n_seed_modals",
		bridge:
			"As in Estonian tahan minna, pean töötama: the second verb does not conjugate. Slovak has one infinitive where Estonian picks -da or -ma.",
		slovakTerm: "Modálne slovesá",
		grammarTerm: "Modal verbs",
	},
	{
		id: "kam-kde",
		title: "Kam? or Kde?",
		tagline: "v / na + accusative or locative",
		glyph: "signpost",
		rule: "v / na for a destination (kam?) take the accusative: idem na stanicu, do mesta; for a place (kde?) the locative: som na stanici, v meste.",
		node: "n_seed_kam_kde",
		bridge: "Exactly the Estonian pair jaama (sisseütlev, kuhu?) and jaamas (seesütlev, kus?).",
		slovakTerm: "Smer a poloha",
		grammarTerm: "Direction vs location (Acc / Loc)",
	},
	{
		id: "present-ujem",
		title: "-ovať verbs: -ujem",
		tagline: "pracovať → pracujem",
		glyph: "briefcase",
		rule: "Verbs in -ovať swap -ova- for -uj-: pracujem, pracuješ, pracuje, pracujeme, pracujete, pracujú.",
		node: "n_seed_v_ujem",
		bridge:
			"A fixed stem change, like õppima → õpin: learn the stem once; the endings are the usual -m, -š, -, -me, -te, -ú.",
		slovakTerm: "Slovesá na -ovať",
		grammarTerm: "-ovať verb conjugation",
	},
	{
		id: "present-em",
		title: "-em / -iem verbs",
		tagline: "písať → píšem, niesť → nesiem",
		glyph: "pen",
		rule: "The -em class: píšem, píšeš, píše, píšeme, píšete, píšu; nesiem, nesieš, nesie … nesú. The stem often changes (písať → píš-).",
		node: "n_seed_v_em",
		bridge:
			"Like Estonian verbs whose stem shifts between forms (tulema → tulen): memorize the ja form and the rest follows.",
		slovakTerm: "Slovesá na -eť/-sť",
		grammarTerm: "-em / -iem verb conjugation",
	},
	{
		id: "plural",
		title: "More than one",
		tagline: "domy, ženy, mestá, bratia",
		glyph: "copy",
		rule: "Nominative plural: masculine things -y (domy), feminine -y / -e (ženy, ulice), neuter -á (mestá), male people -i / -ia / -ovia (študenti, bratia, synovia).",
		node: "n_seed_plural_nom",
		bridge:
			"Estonian has one plural marker -d (majad, naised); Slovak picks the ending by gender, and male people get their own.",
		slovakTerm: "Plurál",
		grammarTerm: "Nominative plural",
	},
	{
		id: "numbers",
		title: "Counting things",
		tagline: "dve kávy, päť káv",
		glyph: "hash",
		rule: "After 2, 3, 4 the noun is nominative plural (dve kávy, tri domy); after 5 and up, and after veľa / málo / koľko, it is genitive plural (päť káv, veľa domov, koľko ľudí).",
		node: "n_seed_numerals",
		bridge:
			"Estonian puts every counted noun in the singular partitive (viis kohvi); Slovak counts 2–4 as a plural and 5+ as 'of' (genitive), like 'a lot of'.",
		slovakTerm: "Číslovky a počítanie",
		grammarTerm: "Numerals & genitive counting",
	},
	{
		id: "cond",
		title: "Would: by + -l",
		tagline: "Chcel by som…",
		glyph: "wand",
		rule: "The conditional is the past -l form plus by (with som / si for I / you): Chcel by som kávu. Išli by sme. Keby som mal čas…",
		node: "n_seed_conditional",
		bridge:
			"Estonian puts -ks on the verb (tahaksin, läheksime); Slovak keeps the -l form and adds the little word by in second position.",
		slovakTerm: "Podmieňovací spôsob",
		grammarTerm: "Conditional mood",
	},
	{
		id: "core-verbs",
		title: "Irregular core verbs",
		tagline: "mať, ísť, chcieť, môcť, vedieť, jesť",
		glyph: "star",
		rule: "The commonest verbs follow no pattern: mám / máš / má, idem / ideš / ide, chcem / chceš / chce, môžem / môžeš / môže, viem / vieš / vie, jem / ješ / je.",
		node: "n_seed_v_irregular",
		bridge: "Like olema, minema, tulema in Estonian, which are irregular too: learn these by heart.",
		repeat: true,
		slovakTerm: "Nepravidelné slovesá",
		grammarTerm: "Irregular core verbs",
	},
	{
		id: "motion",
		title: "Going: ísť vs chodiť",
		tagline: "idem (now) vs chodím (regularly)",
		glyph: "footprints",
		rule: "ísť = one trip, now or planned (idem do školy); chodiť = repeatedly, as a habit (chodím do školy). Prefixes add direction: prísť (arrive), odísť (leave).",
		node: "n_seed_motion",
		bridge: "Estonian uses one verb (lähen kooli / käin koolis); Slovak splits the single trip from the habit.",
		repeat: true,
		slovakTerm: "Slovesá pohybu",
		grammarTerm: "Verbs of motion",
	},
	{
		id: "clitics",
		title: "Little words in second place",
		tagline: "sa, som, mi, ho… always second",
		glyph: "move-horizontal",
		rule: "Short unstressed words (sa, si, som, si, mi, ti, mu, ho, ju, by) sit in second position in the clause: Včera som sa učil. Dal mi ho.",
		node: "n_seed_clitics",
		bridge:
			"Estonian has no such slot: in Slovak these words come right after the first stressed phrase, whatever else moves.",
		pattern: "build",
		slovakTerm: "Príklonky",
		grammarTerm: "Clitics (2nd position)",
	},
	{
		id: "adj-cases",
		title: "Adjectives in other cases",
		tagline: "v novej škole, s dobrým kamarátom",
		glyph: "paintbrush",
		rule: "The adjective takes its noun's case. Feminine: -ej (genitive, dative, locative), -ú (accusative), -ou (instrumental). Masculine and neuter: -ého / -ému / -om / -ým. Plural: -ých / -ým / -ými.",
		node: "n_seed_adj_cases",
		bridge:
			"As in Estonian, where the adjective follows the noun into every case (uues koolis, hea sõbraga); only the endings differ by gender.",
		slovakTerm: "Skloňovanie adjektív",
		grammarTerm: "Adjective case declension",
	},
	{
		id: "cases-mix",
		title: "All six cases",
		tagline: "Mixed: read the trigger, pick the case",
		glyph: "shuffle",
		rule: "Read the word before the blank: the preposition or the verb decides the case.",
		node: "n_seed_case_system",
		union: ["acc-fem", "loc", "acc-people", "gen", "ins", "dat", "kam-kde", "plural", "numbers"],
		slovakTerm: "Pády súhrnne",
		grammarTerm: "Case system review",
	},
	{
		id: "verbs-mix",
		title: "All verb forms",
		tagline: "Mixed: present, past, would",
		glyph: "dices",
		rule: "Read the time words and the subject: they decide tense, person and whether by is needed.",
		node: "n_seed_v_present",
		union: ["present", "present-em", "present-ujem", "past", "cond", "core-verbs", "motion", "modal-inf"],
		slovakTerm: "Slovesné tvary",
		grammarTerm: "Verb forms review",
	},
	...CLUSTER_UNITS,
	...BAND_UNITS,
	...PAIR_UNITS,
];

function courseLessonUnits(course: Course): UnitInfo[] {
	const own: UnitInfo[] = course.units.map((u) => ({
		id: u.id as UnitId,
		title: u.kind === "words" ? `Words: ${u.title.replace(/^Words:\s*/, "")}` : u.title,
		tagline: u.tagline,
		glyph: u.glyph,
		rule: u.rule,
		node: `n_seed_${u.id.replace(/[^a-z0-9]+/gi, "_")}`,
		...(u.grammarTerm ? { grammarTerm: u.grammarTerm } : {}),
		...(u.nativeTerm ? { slovakTerm: u.nativeTerm } : {}),
		...(u.kind === "words"
			? { kind: "words" as const, lemmas: u.lemmas ?? [], repeat: true }
			: {
					match: {
						cat: u.cat,
						tags: u.tags ?? [],
						...(u.variants ? { variants: u.variants } : {}),
						after: u.after,
						...(u.notAfter ? { notAfter: u.notAfter } : {}),
						...(u.skipForms ? { skipForms: u.skipForms } : {}),
						...(u.lemmas ? { lemmas: u.lemmas } : {}),
						...(u.notWith ? { notWith: u.notWith } : {}),
						...(u.distinct ? { distinct: true } : {}),
					},
				}),
	}));
	return [
		{
			id: "words",
			kind: "words",
			title: "First words",
			tagline: "Everyday words in real sentences",
			glyph: "book",
			rule: WORD_RULE,
			grammarTerm: "Core vocabulary",
		},
		...own,
		...BAND_UNITS.map(({ slovakTerm: _native, ...b }) => b),
	];
}

export const allUnits = perCourse((course): UnitInfo[] => (course ? courseLessonUnits(course) : SLOVAK_UNITS));

export function isUnitId(v: unknown): v is UnitId {
	return typeof v === "string" && allUnits().some((u) => u.id === v);
}

export function unitInfo(id: UnitId): UnitInfo {
	return allUnits().find((u) => u.id === id)!;
}

const GEN_PREPS = new Set([
	"do",
	"z",
	"zo",
	"od",
	"bez",
	"u",
	"okolo",
	"vedľa",
	"blízko",
	"počas",
	"podľa",
	"namiesto",
	"vrátane",
]);
const LOC_PREPS = new Set(["v", "vo", "na", "o", "po", "pri"]);
const INS_PREPS = new Set(["s", "so", "pred", "za", "nad", "pod", "medzi"]);
const DAT_PREPS = new Set(["k", "ku", "proti", "vďaka", "kvôli", "napriek", "oproti"]);
const ALL_PREPS = new Set([...GEN_PREPS, ...LOC_PREPS, ...INS_PREPS, ...DAT_PREPS]);

const MAX_WORDS = 10;

function wordBefore(sentence: string, at: number): string {
	const words = sentence.slice(0, at).trim().split(/\s+/);
	const w = words[words.length - 1] ?? "";
	return w.toLowerCase().replace(/^[„“"'(]+|[,.;:!?„“"')]+$/g, "");
}

const PLURAL_MARKERS = new Set([
	"sú",
	"dve",
	"tri",
	"štyri",
	"tieto",
	"moje",
	"tvoje",
	"naše",
	"vaše",
	"všetky",
	"mnohé",
	"niektoré",
	"boli",
	"obe",
	"oba",
	"aké",
	"také",
	"nové",
	"staré",
	"dobré",
	"malé",
	"veľké",
]);
const COUNT_WORDS =
	/^(dva|dve|tri|štyri|dvaja|traja|štyria|päť|šesť|sedem|osem|deväť|desať|jedenásť|dvanásť|pätnásť|dvadsať|tridsať|päťdesiat|sto|tisíc|veľa|málo|koľko|niekoľko|pár|mnoho|dosť|trochu|viac|menej|\d+)$/;
const MODAL_FORMS =
	/^(ne)?(môžem|môžeš|môže|môžeme|môžete|môžu|chcem|chceš|chce|chceme|chcete|chcú|musím|musíš|musí|musíme|musíte|musia|viem|vieš|vie|vieme|viete|vedia|smiem|smieš|smie|smieme|smiete|smú|budem|budeš|bude|budeme|budete|budú)$/;
const CORE_VERBS = new Set([
	"byť",
	"mať",
	"ísť",
	"chcieť",
	"môcť",
	"vedieť",
	"jesť",
	"piť",
	"musieť",
	"spať",
	"stáť",
	"vidieť",
	"dať",
	"povedať",
	"smieť",
]);
const MOTION_VERBS = new Set([
	"ísť",
	"chodiť",
	"prísť",
	"odísť",
	"prichádzať",
	"odchádzať",
	"prejsť",
	"vojsť",
	"vyjsť",
	"cestovať",
	"bežať",
	"letieť",
	"niesť",
	"nosiť",
	"viezť",
	"voziť",
]);
const CLITICS = new Set([
	"sa",
	"si",
	"som",
	"ma",
	"mi",
	"ťa",
	"ti",
	"ho",
	"mu",
	"ju",
	"jej",
	"nás",
	"vás",
	"ich",
	"im",
	"by",
	"sme",
	"ste",
]);
const CLEAN = /^[„“"'(]+|[,.;:!?„“"')]+$/g;

function isNomPlural(lemma: string, gender: string, answer: string, prev: string): boolean {
	if (gender === "masculine-inanimate") return answer === `${lemma}y`;
	if (gender === "neuter") return lemma.endsWith("o") && answer === `${lemma.slice(0, -1)}á`;
	if (gender === "masculine-animate")
		return (
			answer === `${lemma}i` ||
			answer === `${lemma}ia` ||
			answer === `${lemma}ovia` ||
			(lemma.endsWith("k") && answer === `${lemma.slice(0, -1)}ci`) ||
			(lemma.endsWith("h") && answer === `${lemma.slice(0, -1)}si`)
		);
	if (gender === "feminine")
		return lemma.endsWith("a") && answer === `${lemma.slice(0, -1)}y` && PLURAL_MARKERS.has(prev);
	return false;
}

export function classifyAll(entry: LexiconEntry, example: Pick<LexiconExample, "text" | "sk" | "cloze">): UnitId[] {
	const out: UnitId[] = [];
	const c = example.cloze;
	if (!c) return out;
	const n = exampleText(example).split(/\s+/).length;
	if (n > MAX_WORDS) return out;
	const lemma = entryLemma(entry).toLowerCase();
	const answer = c.answer.toLowerCase();
	const prev = wordBefore(exampleText(example), c.at);
	if (entry.cat === "Nouns" || entry.cat === "Places") {
		if (answer === lemma) return out;
		const gender = entry.gender ?? "";
		const femAcc = gender === "feminine" && lemma.endsWith("a") && answer === `${lemma.slice(0, -1)}u`;
		if (COUNT_WORDS.test(prev)) out.push("numbers");
		if (GEN_PREPS.has(prev)) out.push("gen");
		else if (DAT_PREPS.has(prev)) out.push("dat");
		else if (INS_PREPS.has(prev)) {
			if (/(ou|om|ami|mi|ím)$/.test(answer)) out.push("ins");
		} else if (LOC_PREPS.has(prev)) {
			if (femAcc) out.push("kam-kde");
			else {
				out.push("loc");
				if (prev === "v" || prev === "vo" || prev === "na") out.push("kam-kde");
			}
		} else if (femAcc) out.push("acc-fem");
		else if (gender === "masculine-animate" && answer === `${lemma}a`) out.push("acc-people");
		if (!ALL_PREPS.has(prev) && isNomPlural(lemma, gender, answer, prev)) out.push("plural");
		return out;
	}
	if (entry.cat === "Verbs") {
		const toks = exampleText(example)
			.split(/\s+/)
			.map((t) => t.toLowerCase().replace(CLEAN, ""));
		if (answer === lemma) {
			if (MODAL_FORMS.test(prev)) out.push("modal-inf");
		} else {
			const past = /(l|la|lo|li)$/.test(answer);
			if (past)
				out.push(toks.some((t) => t === "by" || t === "keby" || t === "aby" || t === "kiežby") ? "cond" : "past");
			else {
				if (CORE_VERBS.has(lemma)) out.push("core-verbs");
				else if (lemma.endsWith("ovať") && /uj(em|eš|e|eme|ete|ú)$/.test(answer)) out.push("present-ujem");
				else if (
					/(iem|ieš|ie|ieme|iete|em|eš|e|eme|ete|ú)$/.test(answer) &&
					!/(ám|áš|á|áme|áte|ajú|ím|íš|í|íme|íte|ia)$/.test(answer)
				)
					out.push("present-em");
				else out.push("present");
				if (MOTION_VERBS.has(lemma)) out.push("motion");
			}
		}
		if (n >= 3 && n <= 7 && toks.length > 1 && CLITICS.has(toks[1]!)) out.push("clitics");
		return out;
	}
	if (entry.cat === "Adjectives" && answer !== lemma)
		out.push(/(ej|ou|ého|ému|om|ých|ým|ými|ú|iu)$/.test(answer) ? "adj-cases" : "adj");
	return out;
}

export function classifyExample(
	entry: LexiconEntry,
	example: Pick<LexiconExample, "text" | "sk" | "cloze">,
): UnitId | null {
	return classifyAll(entry, example)[0] ?? null;
}

function isFirstWord(entry: LexiconEntry, example: Pick<LexiconExample, "text" | "sk" | "cloze">): boolean {
	if (!example.cloze || example.cloze.answer.length < 3) return false;
	if (exampleText(example).split(/\s+/).length > 8) return false;
	if (entry.origin !== "curated" && (entry.rank ?? Infinity) > 150) return false;
	return example.cloze.answer.toLowerCase() === entryLemma(entry).toLowerCase();
}

const WORD_POS = new Set(["Nouns", "Verbs", "Adjectives", "Adverbs"]);

function inBand(
	entry: LexiconEntry,
	band: readonly [number, number],
	example: Pick<LexiconExample, "text" | "sk" | "cloze">,
): boolean {
	if (!example.cloze || example.cloze.answer.length < 3 || !WORD_POS.has(entry.cat)) return false;
	if (entry.rank === undefined || entry.rank < band[0] || entry.rank >= band[1]) return false;
	if (exampleText(example).split(/\s+/).length > 9) return false;
	return example.cloze.answer.toLowerCase() === entryLemma(entry).toLowerCase();
}

function inCluster(
	lemmas: ReadonlySet<string>,
	entry: LexiconEntry,
	example: Pick<LexiconExample, "text" | "sk" | "cloze">,
): boolean {
	if (!example.cloze || !lemmas.has(entryLemma(entry).toLowerCase())) return false;
	return exampleText(example).split(/\s+/).length <= 9;
}

const ownersOfForm = new WeakMap<readonly LexiconEntry[], Map<string, number>>();

function otherWordsSense(entries: readonly LexiconEntry[], entry: LexiconEntry, ex: LexiconExample): boolean {
	let owners = ownersOfForm.get(entries);
	if (!owners) {
		owners = new Map();
		for (const e of entries)
			for (const form of new Set([entryLemma(e), ...(e.forms ?? [])].map((f) => f.toLowerCase())))
				owners.set(form, (owners.get(form) ?? 0) + 1);
		ownersOfForm.set(entries, owners);
	}
	const answer = ex.cloze!.answer.toLowerCase();
	return (owners.get(answer) ?? 0) > 1 && !translationNamesGloss(entry.en, ex.en);
}

export type ItemKind = "meaning" | "choose" | "type" | "build" | "listen";

export interface LessonExplain {
	contrast: {
		first: { sk: string; en: string; form: string };
		second: { sk: string; en: string; form: string };
		note: string;
	};
	timeline?: { imperfective: string; perfective: string };
	points?: string[];
	tables?: Array<{ title: string; cols: string[]; rows: Array<{ case: string; cells: string[] }> }>;
	trap: string;
	wiki: string;
	checked?: string;
}

export type LessonTask =
	| {
			kind: "grid";
			form: string;
			rows: string[];
			cols: string[];
			cells: Array<{ row: number; col: number; form: string | null; note?: string }>;
			target: { row: number; col: number };
	  }
	| {
			kind: "cue";
			span: string;
			phrase: string;
			question: string;
	  };

export interface LessonItem {
	id: string;
	kind: ItemKind;
	unit: UnitId;
	slug: string;
	lemma: string;
	gloss: string;
	sentence: string;
	translation: string;
	answer: string;
	alternatives?: readonly string[];
	before: string;
	after: string;
	options?: string[];
	tokens?: string[];
	bank?: string[];
	trigger?: string;
	mixed?: boolean;
	again?: boolean;
	againLike?: string;
	hint: string;
	rank?: number;
	cat?: string;
	gender?: string;
	form?: string;
	declension?: Declension;
	forms?: readonly string[];
	person?: Person;
	task?: LessonTask;
	pair?: { id: string; rule: string; bridge: string } & PairExtras;
	known?: WordKnown | null;
	card?: WordCard;
}

export interface AspectSide {
	lemma: string;
	past?: string;
	future?: string;
	example?: { sk: string; en: string; form: string };
}

export interface AspectSketch {
	imperfective: AspectSide;
	perfective: AspectSide;
}

export interface PairExtras {
	cue?: string;
	explain?: LessonExplain;
	aspect?: AspectSketch;
}

export interface WordKnown {
	state: "new" | "learning" | "review";
	due: string;
	reps: number;
}

const CASE_OF_UNIT: Partial<Record<UnitId, CaseName>> = {
	"acc-fem": "accusative",
	"acc-people": "accusative",
	loc: "locative",
	gen: "genitive",
	ins: "instrumental",
	dat: "dative",
};

export type Person = "I" | "you" | "he / she / it" | "we" | "you (plural)" | "they";

function presentPerson(answer: string): Person {
	const a = answer.toLowerCase();
	return a.endsWith("me")
		? "we"
		: a.endsWith("te")
			? "you (plural)"
			: a.endsWith("m")
				? "I"
				: a.endsWith("š")
					? "you"
					: /(ú|ia|jú|u)$/.test(a)
						? "they"
						: "he / she / it";
}

const SUBJECT_PRONOUNS = new Set(["ja", "ty", "on", "ona", "ono", "my", "vy", "oni", "ony"]);

export function unstatedPerson(sentence: string, form: string | undefined): Person | undefined {
	const who = form?.match(/^(.+) form of /)?.[1];
	if (!who || who.includes("(past)")) return undefined;
	const words = sentence.toLowerCase().split(/[^\p{L}]+/u);
	if (words.some((w) => SUBJECT_PRONOUNS.has(w))) return undefined;
	return who as Person;
}

export function formSlot(form: string | undefined): string | undefined {
	const at = form?.lastIndexOf(" of ") ?? -1;
	return at > 0 ? form!.slice(0, at) : undefined;
}

export function describeForm(
	entry: Pick<LexiconEntry, "lemma" | "sk" | "pos" | "cat" | "forms" | "gender" | "formTags" | "declension">,
	answer: string,
	unit: UnitId,
): string | undefined {
	const isVerb = entry.pos === "verb" || entry.cat === "Verbs";
	const a = answer.toLowerCase();
	if (a === entryLemma(entry).toLowerCase()) return undefined;
	const own = unitInfo(unit)?.match;
	if (own) {
		const filled = filledTags(own, entry, answer, activeCourse()?.tag ?? "sk-SK");
		return filled ? `${filled.join(" ")} of ${entryLemma(entry)}` : undefined;
	}
	if (activeCourse()) return undefined;
	const verbUnit = /^(present|past|cond|core-verbs|motion|verbs-mix)/.test(unit);
	if (isVerb && ((entry.forms ?? []).some((f) => f.toLowerCase() === a) || verbUnit)) {
		const past = a.endsWith("li")
			? "they"
			: a.endsWith("la")
				? "she"
				: a.endsWith("lo")
					? "it"
					: a.endsWith("l")
						? "he"
						: null;
		if (past) return `${past} (past) form of ${entry.sk}`;
		return `${presentPerson(a)} form of ${entry.sk}`;
	}
	const kase = CASE_OF_UNIT[unit];
	if (!kase || isVerb) return undefined;
	const number = entry.declension
		? numberIn(cellsOf(entry.declension, answer), kase)
		: entry.cat === "Nouns"
			? numberByEnding(answer, kase, "sk-SK", entry.gender)
			: undefined;
	return `${kase}${number ? ` ${number}` : ""} of ${entry.sk}${entry.gender ? ` (${entry.gender})` : ""}`;
}

export function caseOfUnit(unit: UnitId): CaseName | undefined {
	return CASE_OF_UNIT[unit];
}

export function rankLabel(rank: number | undefined, cat?: string): string | undefined {
	if (rank === undefined) return undefined;
	const tier = rank <= 200 ? "very common" : rank <= 800 ? "common" : rank <= 2000 ? "fairly common" : "less common";
	const of = cat ? ` · #${rank} of ${cat.toLowerCase()}` : "";
	return `${tier}${of}`;
}

export interface Candidate {
	entry: LexiconEntry;
	index: number;
	unit: UnitId;
}

export function candidatesFor(entries: readonly LexiconEntry[], unit: UnitId): Candidate[] {
	const info = unitInfo(unit);
	const out: Candidate[] = [];
	const lemmas = info.lemmas ? new Set(info.lemmas.map((l) => l.toLowerCase())) : null;
	const union = info.union ? new Set<UnitId>(info.union) : null;
	const matcher: CourseUnit[] | null = info.match
		? [{ id: unit, kind: "grammar", title: "", tagline: "", rule: "", glyph: "", ...info.match }]
		: null;
	const tag = activeCourse()?.tag ?? "sk-SK";
	for (const entry of entries) {
		entry.examples.forEach((ex, index) => {
			if (ex.rejected) return;
			if (unit === "words") {
				if (isFirstWord(entry, ex)) out.push({ entry, index, unit });
			} else if (lemmas) {
				if (inCluster(lemmas, entry, ex) && !otherWordsSense(entries, entry, ex)) out.push({ entry, index, unit });
			} else if (info.band) {
				if (inBand(entry, info.band, ex)) out.push({ entry, index, unit });
			} else if (matcher) {
				if (courseUnitsFor(matcher, entry, ex, tag).length) out.push({ entry, index, unit });
			} else if (union) {
				const hit = classifyAll(entry, ex).find((u) => union.has(u));
				if (hit) out.push({ entry, index, unit: hit });
			} else if (classifyAll(entry, ex).includes(unit)) out.push({ entry, index, unit });
		});
	}
	const unknown = beginnerOrder(entries);
	const band = (e: LexiconEntry) => (e.origin === "curated" ? -1 : Math.floor((e.rank ?? 1e9) / 300));
	const words = (c: Candidate) => exampleText(c.entry.examples[c.index]!).split(/\s+/).length;
	const inflected = (c: Candidate) =>
		lemmas && c.entry.examples[c.index]!.cloze!.answer.toLowerCase() !== entryLemma(c.entry).toLowerCase() ? 1 : 0;
	return out.sort(
		(a, b) =>
			inflected(a) - inflected(b) ||
			unknown(a) - unknown(b) ||
			band(a.entry) - band(b.entry) ||
			words(a) - words(b) ||
			(a.entry.rank ?? 1e9) - (b.entry.rank ?? 1e9) ||
			a.entry.slug.localeCompare(b.entry.slug),
	);
}

// The source dictionary ranks each part of speech separately.
const COMMON_RANK = 500;

const rankOfForm = new WeakMap<readonly LexiconEntry[], Map<string, number>>();

export function rareWordsIn(entries: readonly LexiconEntry[]): (c: Candidate) => number {
	const tag = activeCourse()?.tag ?? "sk-SK";
	let ranks = rankOfForm.get(entries);
	if (!ranks) {
		ranks = new Map();
		const taught = taughtWords();
		for (const e of entries) {
			const rank = taught.has(entryLemma(e).toLowerCase()) || isFunctionWord(e) ? 0 : (e.rank ?? COMMON_RANK + 1);
			for (const form of [entryLemma(e), ...(e.forms ?? [])]) {
				const key = form.toLocaleLowerCase(tag);
				if (!ranks.has(key) || ranks.get(key)! > rank) ranks.set(key, rank);
			}
		}
		rankOfForm.set(entries, ranks);
	}
	const known = ranks;
	const memo = new Map<string, number>();
	return (c) => {
		const id = `${c.entry.slug}#${c.index}`;
		const hit = memo.get(id);
		if (hit !== undefined) return hit;
		const ex = c.entry.examples[c.index]!;
		const answer = ex.cloze?.answer.toLocaleLowerCase(tag);
		let count = 0;
		for (const raw of exampleText(ex).split(/\s+/)) {
			const word = raw.replace(/^[^\p{L}]+|[^\p{L}]+$/gu, "");
			if (!word) continue;
			const lower = word.toLocaleLowerCase(tag);
			if (lower === answer) continue;
			const rank = known.get(lower);
			if (rank !== undefined ? rank > COMMON_RANK : word.length >= 7 && word === lower) count++;
		}
		memo.set(id, count);
		return count;
	};
}

function beginnerOrder(entries: readonly LexiconEntry[]): (c: Candidate) => number {
	const rare = rareWordsIn(entries);
	const taught = taughtWords();
	return (c) => (taught.has(entryLemma(c.entry).toLowerCase()) ? 0 : 1) + rare(c);
}

const isFunctionWord = (e: LexiconEntry) => e.origin === "curated" && e.cat === "Phrases" && e.rank === undefined;

const taughtOf = new WeakMap<readonly UnitInfo[], Set<string>>();

function taughtWords(): Set<string> {
	const units = allUnits();
	let taught = taughtOf.get(units);
	if (!taught) {
		taught = new Set(
			units.flatMap((u) => (u.kind === "words" && u.lemmas ? u.lemmas.map((l) => l.toLowerCase()) : [])),
		);
		taughtOf.set(units, taught);
	}
	return taught;
}

export function rng(seed: number): () => number {
	let a = seed >>> 0;
	return () => {
		a = (a + 0x6d2b79f5) >>> 0;
		let t = a;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

export function shuffle<T>(list: readonly T[], rand: () => number): T[] {
	const a = [...list];
	for (let i = a.length - 1; i > 0; i--) {
		const j = Math.floor(rand() * (i + 1));
		[a[i], a[j]] = [a[j]!, a[i]!];
	}
	return a;
}

const fold = (s: string) => foldDiacritics(s.toLowerCase());

export function matchCase(form: string, like: string): string {
	const capital = like.charAt(0) !== like.charAt(0).toLowerCase();
	return capital ? form.charAt(0).toLocaleUpperCase("sk-SK") + form.slice(1) : form.toLowerCase();
}

export function formOptions(
	entry: LexiconEntry,
	answer: string,
	pool: readonly string[],
	rand: () => number,
): string[] {
	const seen = new Set([fold(answer)]);
	const picks: string[] = [];
	const own = [
		entryLemma(entry),
		...(entry.forms ?? []),
		...(entry.declension?.singular ?? []),
		...(entry.declension?.plural ?? []),
	];
	const add = (f: string) => {
		if (!f || f.includes(" ")) return;
		const k = fold(f);
		if (seen.has(k)) return;
		seen.add(k);
		picks.push(matchCase(f, answer));
	};
	if (fold(entryLemma(entry)) !== fold(answer)) add(entryLemma(entry));
	for (const f of shuffle(own, rand)) if (picks.length < 3) add(f);
	if (picks.length === 0) for (const f of shuffle([...pool], rand)) if (picks.length < 3) add(f);
	return shuffle([answer, ...picks], rand);
}

export function sentenceTokens(sentence: string): string[] {
	return sentence.trim().split(/\s+/).filter(Boolean);
}

const MOVABLE_ADVERBS = new Set(
	[
		"zajtra dnes včera ráno večer teraz potom často vždy niekedy doma tu tam",
		"завтра сегодня вчера утром вечером днём днем ночью сейчас потом часто всегда иногда дома здесь там",
	]
		.join(" ")
		.split(" "),
);

export function sameSentence(expected: string[], given: string[], tag = activeCourse()?.tag ?? "sk-SK"): boolean {
	const bare = (ws: string[]) =>
		ws.map((w) => normalizeAnswer(w, tag).replace(/^[„“"'(]+|[,.;:!?„“"')]+$/g, "")).filter(Boolean);
	const e = bare(expected);
	const g = bare(given);
	if (e.join(" ") === g.join(" ")) return true;
	if (!/^(sk|ru)\b/.test(tag) || e.length !== g.length || e.length < 2) return false;
	const moved = [
		MOVABLE_ADVERBS.has(e[0]!) ? [...e.slice(1), e[0]!] : null,
		MOVABLE_ADVERBS.has(e.at(-1)!) ? [e.at(-1)!, ...e.slice(0, -1)] : null,
	];
	return moved.some((m) => m !== null && m.join(" ") === g.join(" ") && !CLITICS.has(m[0]!));
}

const VERDICT_RANK: Record<AnswerVerdict, number> = { wrong: 0, accents: 1, exact: 2 };

const heardWords = (s: string) =>
	s
		.split(/[\s\-‐–—]+/u)
		.map((w) => w.replace(/^[„“"'‘’(¿¡]+|[,.;:!?„“"'‘’)…]+$/gu, ""))
		.filter(Boolean);

export function gradeListen(
	item: Pick<LessonItem, "answer" | "sentence"> & { before?: string },
	given: string,
	tag = "sk-SK",
): AnswerVerdict {
	const typed = heardWords(given);
	if (typed.length === 0) return "wrong";
	if (typed.length === 1) return compareAnswer(item.answer, typed[0]!, tag);
	const words = heardWords(item.sentence);
	const answerWords = heardWords(item.answer).length || 1;
	const key = (w: string) => normalizeAnswer(w, tag);
	const blank =
		item.before !== undefined
			? heardWords(item.before).length
			: Math.max(0, words.map(key).indexOf(key(heardWords(item.answer)[0] ?? "")));
	let best: AnswerVerdict = "wrong";
	for (let from = Math.max(0, blank + answerWords - typed.length); from <= blank; from++) {
		const run = words.slice(from, from + typed.length);
		if (run.length !== typed.length) continue;
		const verdict = compareAnswer(run.join(" "), typed.join(" "), tag);
		if (VERDICT_RANK[verdict] > VERDICT_RANK[best]) best = verdict;
	}
	return best;
}

export function unheardWord(sentence: string, given: string, tag = "sk-SK"): string | undefined {
	const trimEdges = (w: string) => w.replace(/^[„“"'(¿¡]+|[,.;:!?„“"')…]+$/gu, "");
	const key = (w: string) => foldDiacritics(trimEdges(w.normalize("NFC").toLocaleLowerCase(tag)));
	const heard = new Set(sentence.split(/\s+/).map(key));
	const typed = given
		.trim()
		.split(/\s+/)
		.find((w) => key(w) !== "" && !heard.has(key(w)));
	return typed === undefined ? undefined : trimEdges(typed);
}

const LESSON_PATTERN: ItemKind[] = [
	"meaning",
	"meaning",
	"choose",
	"type",
	"build",
	"type",
	"listen",
	"type",
	"choose",
	"build",
	"listen",
	"type",
];

const GRAMMAR_FIRST_PATTERN: ItemKind[] = [
	"choose",
	"type",
	"meaning",
	"build",
	"type",
	"listen",
	"type",
	"choose",
	"build",
	"listen",
	"meaning",
	"type",
];

const PRACTICED_PATTERN: ItemKind[] = [
	"type",
	"type",
	"choose",
	"type",
	"listen",
	"type",
	"build",
	"type",
	"type",
	"listen",
	"type",
	"type",
];

const STRONG_PATTERN: ItemKind[] = [
	"type",
	"type",
	"build",
	"type",
	"listen",
	"type",
	"type",
	"build",
	"type",
	"listen",
	"type",
	"type",
];
const BUILD_PATTERN: ItemKind[] = [
	"build",
	"build",
	"listen",
	"build",
	"build",
	"build",
	"listen",
	"build",
	"build",
	"build",
	"listen",
	"build",
];

export const NEW_WORDS_PER_LESSON = 6;

const MIX_SLOTS: Record<UnitStage, number[]> = { new: [5, 9], practiced: [2, 5, 8, 11], strong: [1, 3, 5, 7, 9, 11] };

export const CONTRAST: Partial<Record<UnitId, UnitId[]>> = {
	present: ["past", "present-em", "present-ujem"],
	"acc-fem": ["loc", "gen"],
	loc: ["acc-fem", "gen"],
	"acc-people": ["acc-fem", "gen"],
	gen: ["loc", "acc-people"],
	ins: ["loc", "gen"],
	adj: ["acc-fem", "loc"],
	past: ["present", "cond"],
	dat: ["loc", "gen"],
	"modal-inf": ["present"],
	"kam-kde": ["loc", "acc-fem"],
	"present-ujem": ["present", "present-em"],
	"present-em": ["present", "present-ujem"],
	plural: ["gen", "acc-fem"],
	numbers: ["gen", "plural"],
	cond: ["past"],
	"core-verbs": ["present", "motion"],
	motion: ["core-verbs", "present"],
	"adj-cases": ["adj", "loc"],
};

export type UnitStage = "new" | "practiced" | "strong";

export function isUnitStage(value: unknown): value is UnitStage {
	return value === "new" || value === "practiced" || value === "strong";
}

export function unitStage(lessons: number, accuracy: number | null): UnitStage {
	if (unitDone(lessons, accuracy)) return "strong";
	return lessons >= 2 && (accuracy ?? 0) >= 0.6 ? "practiced" : "new";
}

export function triggerOf(sentence: string, at: number, unit?: UnitId): string | undefined {
	const w = wordBefore(sentence, at);
	const own = unit ? unitInfo(unit)?.match : undefined;
	if (own || activeCourse()) return own?.after?.includes(w) ? w : undefined;
	return ALL_PREPS.has(w) ? w : undefined;
}

function stripUnclosedParens(text: string): string {
	let depth = 0;
	let openAt = -1;
	for (let index = 0; index < text.length; index += 1) {
		const character = text[index];
		if (character === "(") {
			if (depth === 0) openAt = index;
			depth += 1;
		} else if (character === ")") {
			if (depth > 0) {
				depth -= 1;
				if (depth === 0) openAt = -1;
			} else {
				return text.slice(0, index).trim();
			}
		}
	}
	return depth > 0 && openAt >= 0 ? text.slice(0, openAt).trim() : text;
}

export function shortGloss(en: string): string {
	const first = (sensesOf(en)[0] ?? en).replace(/\s*\((im)?perfective\)\s*$/, "").trim();
	return stripUnclosedParens(first)
		.replace(/[;,:\s]+$/, "")
		.trim();
}

export function conciseGloss(english: string): string {
	const firstSense = shortGloss(english);
	return shownSense(firstSense) || firstSense;
}

const glossWords = (sense: string) =>
	withoutNotes(sense)
		.toLowerCase()
		.split(/[^\p{L}]+/u)
		.filter((w) => w.length >= 2 && !GLOSS_FILLER.has(w));

const GLOSS_FILLER = new Set([
	"to",
	"of",
	"in",
	"on",
	"at",
	"an",
	"be",
	"or",
	"is",
	"as",
	"by",
	"the",
	"and",
	"for",
	"with",
	"something",
	"someone",
	"re",
	"first",
	"second",
	"third",
	"person",
	"singular",
	"plural",
	"masculine",
	"feminine",
	"neuter",
	"nominative",
	"accusative",
	"genitive",
	"dative",
	"instrumental",
	"locative",
	"prepositional",
	"pronoun",
	"personal",
	"subject",
	"object",
	"form",
	"short",
	"used",
	"unstressed",
	"stressed",
	"position",
	"informal",
	"formal",
	"polite",
	"case",
]);

const PRONOUN_FORMS: Readonly<Record<string, readonly string[]>> = {
	he: ["him", "his"],
	she: ["her", "hers"],
	it: ["its"],
	they: ["them", "their", "theirs"],
	we: ["us", "our", "ours"],
	you: ["your", "yours"],
};

const matchedStem = (w: string, said: string): number => {
	const stems = [
		w,
		...(w.length >= 4 ? [w.slice(0, -1)] : []),
		...(w.length >= 6 && w.endsWith("ly") ? [w.slice(0, -2)] : []),
	].join("|");
	const hit = new RegExp(`(?<!\\p{L})(${stems})(?:s|es|d|ed|ing|ies)?(?!\\p{L})`, "u").exec(said);
	return hit ? hit[1]!.length : 0;
};

const PRONOUNS = new Set(["i", "you", "he", "she", "it", "we", "they", "thou", "me", "him", "her", "us", "them"]);

const telling = (sense: string) => {
	const words = glossWords(sense);
	const content = words.filter((w) => !PRONOUNS.has(w));
	return content.length ? content : words;
};

const matchedLength = (words: readonly string[], said: string) =>
	Math.max(
		0,
		...words.map((w) => Math.max(matchedStem(w, said), ...(PRONOUN_FORMS[w] ?? []).map((f) => matchedStem(f, said)))),
	);

const namesSense = (sense: string, translation: string) =>
	matchedLength(glossWords(sense), translation.toLowerCase()) > 0;

function withoutNotes(sense: string): string {
	let depth = 0;
	let out = "";
	for (const ch of sense) {
		if (ch === "(" || ch === "[") depth++;
		else if (ch === ")" || ch === "]") depth = Math.max(0, depth - 1);
		else if (depth === 0) out += ch;
	}
	return out
		.replace(/\s+/g, " ")
		.replace(/\s+([,.])/g, "$1")
		.trim();
}

function sensesOf(en: string): string[] {
	const senses: string[] = [];
	let depth = 0;
	let start = 0;
	for (let i = 0; i < en.length; i++) {
		const ch = en[i];
		if (ch === "(") depth++;
		else if (ch === ")") depth = Math.max(0, depth - 1);
		else if (ch === ";" && depth === 0) {
			senses.push(en.slice(start, i));
			start = i + 1;
		}
	}
	senses.push(en.slice(start));
	const split = depth === 0 ? senses : en.split(";");
	return split.map((s) => s.trim()).filter(Boolean);
}

const LONG_SENSE = 40;

function shownSense(sense: string): string {
	const [before, ...rest] = sense.split(":");
	const after = rest.join(":").trim();
	const label = after && (glossWords(before!).length === 0 || /\bform of\b/i.test(before!));
	const shown = withoutNotes(label ? after : before!).replace(/[.]$/, "");
	if (shown.length <= LONG_SENSE) return shown;
	const quoted = [...shown.matchAll(/"([^"]+)"/g)].map((m) => m[1]!);
	if (quoted.length) return quoted.join(", ");
	const items = shown.split(/,\s*/);
	let kept = items[0]!;
	for (const item of items.slice(1)) {
		if (kept.length + 2 + item.length > LONG_SENSE) break;
		kept += `, ${item}`;
	}
	return kept;
}

export function senseIn(en: string, translation: string): string {
	const senses = sensesOf(en);
	const said = translation.toLowerCase();
	let best = senses[0] ?? en;
	let bestScore = 0;
	for (const sense of senses) {
		const score = matchedLength(telling(sense), said);
		if (score > bestScore) {
			best = sense;
			bestScore = score;
		}
	}
	return shownSense(best);
}

export function translationNamesGloss(en: string, translation: string): boolean {
	const senses = sensesOf(en).filter((s) => glossWords(s).length > 0);
	return senses.length === 0 || senses.some((s) => namesSense(s, translation));
}

function wordOptions(
	answer: string,
	lemma: string,
	pool: readonly string[],
	rand: () => number,
	meaning?: { own: string; glosses: ReadonlyMap<string, readonly string[]> },
): string[] {
	const seen = new Set([fold(answer), fold(lemma)]);
	const ownSenses = glossSenses(meaning?.own);
	const sharesMeaning = (f: string) =>
		(meaning?.glosses.get(fold(f)) ?? []).some((en) => [...glossSenses(en)].some((s) => ownSenses.has(s)));
	const picks: string[] = [];
	for (const f of shuffle([...pool], rand)) {
		if (picks.length >= 3) break;
		const k = fold(f);
		if (!f || seen.has(k) || sharesMeaning(f)) continue;
		seen.add(k);
		picks.push(matchCase(f, answer));
	}
	return shuffle([answer, ...picks], rand);
}

export function glossSenses(en: string | undefined): Set<string> {
	return new Set(
		(en ?? "")
			.toLowerCase()
			.replace(/\([^)]*\)/g, "")
			.split(/[;,/]/)
			.map((s) => s.replace(/^(to|a|an|the)\s+/, "").trim())
			.filter(Boolean),
	);
}

export function glossesOf(top: readonly Candidate[]): Map<string, string[]> {
	const out = new Map<string, string[]>();
	for (const c of top) {
		const k = fold(entryLemma(c.entry));
		const list = out.get(k) ?? [];
		if (!list.includes(c.entry.en)) list.push(c.entry.en);
		out.set(k, list);
	}
	return out;
}

function meaningChoices(
	translation: string,
	pool: readonly string[],
	rand: () => number,
	sameAs: readonly string[] = [],
): string[] {
	const own = translation.trim();
	const taken = new Set([meaningKey(own), ...sameAs.map(meaningKey)]);
	const others: string[] = [];
	for (const p of pool.map((p) => p.trim())) {
		const k = meaningKey(p);
		if (!p || taken.has(k)) continue;
		taken.add(k);
		others.push(p);
	}
	const near = shuffle(others, rand)
		.sort((a, b) => Math.abs(a.length - own.length) - Math.abs(b.length - own.length))
		.slice(0, 6);
	return shuffle([own, ...shuffle(near, rand).slice(0, 2)], rand);
}

export function buildItem(
	c: Candidate,
	kind: ItemKind,
	pool: readonly string[],
	rand: () => number,
	glosses: ReadonlyMap<string, readonly string[]> = new Map(),
): LessonItem {
	const ex = c.entry.examples[c.index]!;
	const { answer, at } = ex.cloze!;
	const info = unitInfo(c.unit);
	const vocabulary = info.kind === "words" || c.unit === "modal-inf";
	const item: LessonItem = {
		id: `${c.entry.slug}#${c.index}`,
		kind,
		unit: c.unit,
		slug: c.entry.slug,
		lemma: entryLemma(c.entry),
		gloss: c.entry.en,
		sentence: exampleText(ex),
		translation: ex.en,
		answer,
		before: exampleText(ex).slice(0, at),
		after: exampleText(ex).slice(at + answer.length),
		hint: vocabulary ? senseIn(c.entry.en, ex.en) : entryLemma(c.entry),
		card: wordCardOf(c.entry, c.index),
	};
	if (c.entry.rank !== undefined) item.rank = c.entry.rank;
	if (c.entry.cat) item.cat = c.entry.cat;
	if (c.entry.gender) item.gender = c.entry.gender;
	const form = describeForm(c.entry, answer, c.unit);
	if (form) item.form = form;
	if (caseOfUnit(c.unit)) {
		if (c.entry.declension) item.declension = c.entry.declension;
		else if (c.entry.forms?.length) item.forms = c.entry.forms;
	}
	const person = vocabulary ? undefined : unstatedPerson(exampleText(ex), form);
	if (person) item.person = person;
	const tag = activeCourse()?.tag ?? "sk-SK";
	const alts = [...knownVariants(answer, tag), ...(info.match ? sameCellForms(c.entry, answer, tag) : [])];
	if (alts.length > 0) item.alternatives = alts;
	const trigger = vocabulary ? undefined : triggerOf(exampleText(ex), at, c.unit);
	if (trigger) item.trigger = trigger;
	const options = () =>
		info.kind === "words"
			? wordOptions(answer, entryLemma(c.entry), pool, rand, { own: c.entry.en, glosses })
			: formOptions(c.entry, answer, pool, rand);
	if (kind === "choose") item.options = options();
	if (kind === "build") {
		const tokens = sentenceTokens(exampleText(ex));
		item.tokens = tokens;
		const bare = (w: string) => normalizeAnswer(w, tag).replace(/[,.;:!?]+$/u, "");
		const inSentence = new Set(tokens.map(bare));
		const extra = options()
			.filter(
				(o) =>
					fold(o) !== fold(answer) &&
					!inSentence.has(bare(o)) &&
					compareAnswer(answer, o, tag, item.alternatives ?? []) !== "exact",
			)
			.slice(0, 2);
		item.bank = shuffle([...tokens, ...extra], rand);
	}
	return item;
}

export type LessonFocus = "mixups" | "personal";

export interface LessonPlan {
	unit: UnitId;
	items: LessonItem[];
	stage?: UnitStage;
	bridges?: Array<"et" | "fi" | "ru" | "de">;
	patterns?: VerbPattern[];
	unmet?: string[];
	introductions?: Record<string, WordCardExample>;
	gender?: AtlasGender;
	focus?: LessonFocus;
	spares?: LessonItem[];
}

const WARMUP_PATTERN: ItemKind[] = ["meaning", "choose", "type", "type", "type", "type"];

export function buildLesson(
	entries: readonly LexiconEntry[],
	unit: UnitId,
	opts: {
		seed: number;
		recent?: ReadonlySet<string>;
		length?: number;
		stage?: UnitStage;
		mix?: readonly UnitId[];
		pattern?: readonly ItemKind[];
		gender?: AtlasGender;
		weakGender?: AtlasGender;
		warmup?: boolean;
	},
): LessonPlan {
	const rand = rng(opts.seed);
	const info = unitInfo(unit);
	const stage = opts.stage ?? "new";
	const length = opts.warmup ? WARMUP_PATTERN.length : (opts.length ?? LESSON_PATTERN.length);
	const base =
		opts.pattern ??
		(opts.warmup
			? WARMUP_PATTERN
			: info.pattern === "build"
				? BUILD_PATTERN
				: stage === "strong"
					? STRONG_PATTERN
					: stage === "practiced"
						? PRACTICED_PATTERN
						: info.kind === "words"
							? LESSON_PATTERN
							: GRAMMAR_FIRST_PATTERN);
	const pattern = base.slice(0, length);
	const cost = beginnerOrder(entries);
	const sourceFor = (u: UnitId, filterGender?: AtlasGender, weakGender?: AtlasGender, preferTriggers = false) => {
		const raw = candidatesFor(entries, u);
		const filtered = filterGender ? raw.filter((c) => genderColumn(c.entry.gender) === filterGender) : raw;
		const poolCandidates = filtered.length >= 4 ? filtered : raw;
		const top = poolCandidates.slice(0, unitInfo(u).kind === "words" ? 400 : 160);
		const fresh = top.filter((c) => !opts.recent?.has(`${c.entry.slug}#${c.index}`));
		const baseList = fresh.length >= length ? fresh : top;
		if (preferTriggers) {
			const withTrigger = baseList.filter((candidate) => {
				const ex = candidate.entry.examples[candidate.index]!;
				return Boolean(ex.cloze && triggerOf(exampleText(ex), ex.cloze.at, u));
			});
			const withoutTrigger = baseList.filter((candidate) => !withTrigger.includes(candidate));
			if (withTrigger.length > 0) {
				const sortedTriggers = shuffle(withTrigger, rand).sort((a, b) => cost(a) - cost(b));
				const sortedRest = shuffle(withoutTrigger, rand).sort((a, b) => cost(a) - cost(b));
				return { top, list: [...sortedTriggers, ...sortedRest] };
			}
		}
		if (weakGender && !filterGender) {
			const weakItems = baseList.filter((c) => genderColumn(c.entry.gender) === weakGender);
			const otherItems = baseList.filter((c) => genderColumn(c.entry.gender) !== weakGender);
			if (weakItems.length >= 2) {
				const mixed: Candidate[] = [];
				const shufWeak = shuffle(weakItems, rand).sort((a, b) => cost(a) - cost(b));
				const shufOther = shuffle(otherItems, rand).sort((a, b) => cost(a) - cost(b));
				let w = 0;
				let o = 0;
				while (w < shufWeak.length || o < shufOther.length) {
					if (w < shufWeak.length) mixed.push(shufWeak[w++]!);
					if (w < shufWeak.length) mixed.push(shufWeak[w++]!);
					if (o < shufOther.length) mixed.push(shufOther[o++]!);
				}
				return { top, list: mixed };
			}
		}
		const shuffled = shuffle(baseList, rand);
		return { top, list: shuffled.sort((a, b) => cost(a) - cost(b)) };
	};
	const main = sourceFor(unit, opts.gender, opts.weakGender, Boolean(opts.warmup));
	let unmet: string[] | undefined;
	if (info.kind === "words" && info.repeat && stage === "new") {
		const seen = new Map<string, number>();
		for (const id of opts.recent ?? []) {
			const slug = id.split("#")[0]!;
			seen.set(slug, (seen.get(slug) ?? 0) + 1);
		}
		const slugs = [...new Set(main.top.map((c) => c.entry.slug))];
		const chosen = new Set(
			slugs
				.map((slug, order) => ({ slug, order, seen: seen.get(slug) ?? 0 }))
				.sort((a, b) => a.seen - b.seen || a.order - b.order)
				.slice(0, NEW_WORDS_PER_LESSON)
				.map((w) => w.slug),
		);
		main.list = main.list.filter((c) => chosen.has(c.entry.slug));
		unmet = [...chosen].filter((slug) => !seen.has(slug));
	}
	const mixes = (opts.mix ?? [])
		.filter((u) => u !== unit)
		.map((u) => sourceFor(u))
		.filter((m) => m.list.length > 0);
	const poolOf = (top: Candidate[], u: UnitId) =>
		unitInfo(u).kind === "words"
			? [...new Set(top.map((c) => entryLemma(c.entry)))]
			: top.map((c) => c.entry.examples[c.index]!.cloze!.answer);
	const pool = poolOf(main.top, unit);
	const used = new Set<string>();
	const keyOf = (c: Candidate) => (info.repeat ? `${c.entry.slug}#${c.index}` : c.entry.slug);
	const patterns = stage === "new" ? verbPatterns(entries, unit) : [];
	const items: LessonItem[] = [];
	const spreads = info.kind === "words" && info.repeat === true;
	const asked = new Map<string, number>();
	pattern.forEach((kind, slot) => {
		const fits = (c: Candidate) => {
			const ex = c.entry.examples[c.index]!;
			const n = exampleText(ex).split(/\s+/).length;
			if (kind === "build") return n >= 3 && n <= 7;
			if (kind === "meaning") return n >= 3;
			if (kind === "choose" && info.kind === "words") return fold(ex.cloze!.answer) === fold(entryLemma(c.entry));
			return true;
		};
		const take = (list: Candidate[]) => {
			const open = list.filter((c) => !used.has(keyOf(c)));
			if (!spreads) return open.find(fits) ?? open[0];
			const fewest = Math.min(...open.map((c) => asked.get(c.entry.slug) ?? 0));
			const least = open.filter((c) => (asked.get(c.entry.slug) ?? 0) === fewest);
			return least.find(fits) ?? open.find(fits) ?? least[0];
		};
		const mix = MIX_SLOTS[stage].includes(slot) && mixes.length > 0 ? mixes[Math.floor(rand() * mixes.length)]! : null;
		const fromMix = mix ? take(mix.list) : undefined;
		const pick = fromMix ?? take(main.list);
		if (!pick) return;
		used.add(keyOf(pick));
		asked.set(pick.entry.slug, (asked.get(pick.entry.slug) ?? 0) + 1);
		const top = fromMix ? mix!.top : main.top;
		const item = buildItem(pick, kind, fromMix ? poolOf(mix!.top, pick.unit) : pool, rand, glossesOf(top));
		if (kind === "meaning") {
			const own = sentenceKey(item.sentence);
			const sameSentenceAs = (c: Candidate) => sentenceKey(exampleText(c.entry.examples[c.index]!)) === own;
			item.options = meaningChoices(
				item.translation,
				top
					.filter((c) => c.entry.slug !== pick.entry.slug && !sameSentenceAs(c))
					.map((c) => c.entry.examples[c.index]!.en),
				rand,
				top.filter(sameSentenceAs).map((c) => c.entry.examples[c.index]!.en),
			);
		}
		if (fromMix) item.mixed = true;
		items.push(item);
	});
	const spares =
		info.kind === "words" ? [] : spareItems(main.list, used, keyOf, items, pool, rand, glossesOf(main.top));
	const introductions = unmet
		? introSentences(unit, main.top, unmet, new Set(items.map((i) => sentenceKey(i.sentence))), cost)
		: {};
	return {
		unit,
		items: cardsWithoutOtherSentences(items),
		stage,
		...(unmet ? { unmet } : {}),
		...(Object.keys(introductions).length ? { introductions } : {}),
		...(patterns.length ? { patterns } : {}),
		...(opts.gender ? { gender: opts.gender } : {}),
		...(spares.length ? { spares } : {}),
	};
}

const SPARE_LIMIT = 12;

function spareItems(
	list: readonly Candidate[],
	used: ReadonlySet<string>,
	keyOf: (c: Candidate) => string,
	items: readonly LessonItem[],
	pool: readonly string[],
	rand: () => number,
	glosses: ReadonlyMap<string, readonly string[]>,
): LessonItem[] {
	const asked = new Set(items.map((i) => sentenceKey(i.sentence)));
	const spares: LessonItem[] = [];
	for (const c of list) {
		if (spares.length >= SPARE_LIMIT) break;
		if (used.has(keyOf(c)) || asked.has(sentenceKey(exampleText(c.entry.examples[c.index]!)))) continue;
		const item = buildItem(c, "type", pool, rand, glosses);
		if (!slotOf(item)) continue;
		asked.add(sentenceKey(item.sentence));
		spares.push({ ...item, id: `spare-${item.id}` });
	}
	return spares;
}

export const RELEARN_GAP = 3;

function slotLabel(item: Pick<LessonItem, "form">): string | undefined {
	const at = item.form?.lastIndexOf(" of ") ?? -1;
	return at > 0 ? item.form!.slice(0, at) : undefined;
}

export function slotOf(item: Pick<LessonItem, "unit" | "gender" | "form">): string | undefined {
	const label = slotLabel(item);
	return label ? `${item.unit}|${item.gender ?? ""}|${label}` : undefined;
}

export function withRelearn(plan: LessonPlan, index: number, missed: LessonItem): LessonPlan {
	const slot = slotOf(missed);
	const spare = slot ? plan.spares?.find((s) => s.slug !== missed.slug && slotOf(s) === slot) : undefined;
	const id = `${missed.id}~again`;
	if (!spare) {
		return { ...plan, items: [...plan.items, { ...missed, id, kind: "type", again: true, options: undefined }] };
	}
	const again: LessonItem = { ...spare, id, again: true, againLike: slotLabel(missed), options: undefined };
	const items = [...plan.items];
	items.splice(Math.min(index + 1 + RELEARN_GAP, items.length), 0, again);
	return { ...plan, items, spares: plan.spares!.filter((s) => s !== spare) };
}

function introSentences(
	unit: UnitId,
	candidates: readonly Candidate[],
	slugs: readonly string[],
	asked: ReadonlySet<string>,
	cost: (c: Candidate) => number,
): Record<string, WordCardExample> {
	const fits = (c: Candidate) => {
		const en = c.entry.examples[c.index]!.en;
		const lemma = entryLemma(c.entry);
		if (pictureFor(unit, lemma) && !pictureFor(unit, lemma, en)) return false;
		return translationNamesGloss(c.entry.en, en);
	};
	const out: Record<string, WordCardExample> = {};
	for (const slug of slugs) {
		const own = candidates
			.filter((c) => c.entry.slug === slug && !asked.has(sentenceKey(exampleText(c.entry.examples[c.index]!))))
			.filter((c) => exampleText(c.entry.examples[c.index]!).split(/\s+/).length <= 8)
			.filter(fits)
			.sort((a, b) => cost(a) - cost(b));
		const pick = own[0];
		if (!pick) continue;
		const ex = pick.entry.examples[pick.index]!;
		const text = exampleText(ex);
		const { answer, at } = ex.cloze!;
		out[slug] = { before: text.slice(0, at), word: answer, after: text.slice(at + answer.length), en: ex.en };
	}
	return out;
}

export const PAIRS_TASK_SLOTS = [3, 7, 11];

export function buildPairsLesson(
	entries: readonly LexiconEntry[],
	unit: UnitId,
	opts: {
		seed: number;
		length?: number;
		recent?: ReadonlySet<string>;
		tasks?: readonly LessonItem[];
		pairInfo?: (pair: PairDef) => PairExtras | undefined;
	},
): LessonPlan {
	const rand = rng(opts.seed);
	const length = opts.length ?? LESSON_PATTERN.length;
	const chapter = unit.startsWith("pairs-") ? unit.slice("pairs-".length) : unit;
	const deck = pairsWithSentences(entries, chapterPairs(chapter)).flatMap(({ pair, sentences }) =>
		sentences.map((s) => ({ pair, s })),
	);
	const shuffled = shuffle(deck, rand);
	const fresh = shuffled.filter((x) => !opts.recent?.has(`${x.s.entry.slug}#${x.s.index}`));
	const order = [...fresh, ...shuffled.filter((x) => opts.recent?.has(`${x.s.entry.slug}#${x.s.index}`))];
	const tasks = [...(opts.tasks ?? [])];
	const items: LessonItem[] = [];
	for (let k = 0; items.length < length && order.length > 0;) {
		if (tasks.length > 0 && PAIRS_TASK_SLOTS.includes(items.length)) {
			items.push(tasks.shift()!);
			continue;
		}
		const pick = order[k % order.length]!;
		items.push(pairItem(pick, unit, entries, rand, opts.pairInfo?.(pick.pair)));
		k++;
	}
	return { unit, items };
}

function pairItem(
	{ pair, s }: { pair: PairDef; s: PairSentence },
	unit: UnitId,
	entries: readonly LexiconEntry[],
	rand: () => number,
	info?: PairExtras,
): LessonItem {
	const ex = s.entry.examples[s.index]!;
	const gloss = (lemma: string) => {
		const members = pairMembers(entries, pair);
		const e = members?.[pair.a === lemma ? 0 : 1];
		return e ? e.en.split(";")[0]!.trim() : lemma;
	};
	return {
		id: `${s.entry.slug}#${s.index}`,
		kind: "choose",
		unit,
		slug: s.entry.slug,
		lemma: entryLemma(s.entry),
		gloss: s.entry.en,
		sentence: exampleText(ex),
		translation: ex.en,
		answer: s.member === "a" ? pair.a : pair.b,
		form: s.form,
		before: exampleText(ex).slice(0, s.at),
		after: exampleText(ex).slice(s.at + s.form.length),
		hint: `${pair.a} = ${gloss(pair.a)} · ${pair.b} = ${gloss(pair.b)}`,
		options: shuffle([pair.a, pair.b], rand),
		pair: {
			id: pair.id,
			rule: pair.rule,
			bridge: pair.bridge,
			...(info?.cue ? { cue: info.cue } : {}),
			...(info?.explain ? { explain: info.explain } : {}),
			...(info?.aspect ? { aspect: info.aspect } : {}),
		},
	};
}

export function patternExamples(
	items: readonly LessonItem[],
	current: LessonItem | undefined,
	limit = 2,
): LessonItem[] {
	if (!current || current.task) return [];
	return items
		.filter((o) => !o.task && o.unit === current.unit && o.sentence !== current.sentence && !o.again)
		.slice(0, limit);
}

export function buildBlitz(
	entries: readonly LexiconEntry[],
	units: readonly UnitId[],
	seed: number,
	count = 40,
): LessonPlan & { units: UnitId[] } {
	const rand = rng(seed);
	const per = units.map((u) => {
		const top = candidatesFor(entries, u).slice(0, 120);
		return {
			u,
			top,
			glosses: glossesOf(top),
			pool:
				unitInfo(u).kind === "words"
					? [...new Set(top.map((c) => entryLemma(c.entry)))]
					: top.map((c) => c.entry.examples[c.index]!.cloze!.answer),
		};
	});
	const items: LessonItem[] = [];
	const used = new Set<string>();
	for (let i = 0; i < count * 3 && items.length < count; i++) {
		const group = per[Math.floor(rand() * per.length)];
		if (!group || group.top.length === 0) continue;
		const c = group.top[Math.floor(rand() * group.top.length)]!;
		const id = `${c.entry.slug}#${c.index}`;
		if (used.has(id)) continue;
		used.add(id);
		items.push(buildItem(c, "choose", group.pool, rand, group.glosses));
	}
	return {
		unit: units[0] ?? (allUnits().find((u) => !u.kind || u.kind === "grammar")?.id as UnitId),
		units: [...units],
		items: cardsWithoutOtherSentences(items),
	};
}

export type RepVerdict = "exact" | "accents" | "wrong";

const XP_FOR: Record<ItemKind, number> = { meaning: 4, choose: 5, type: 10, build: 10, listen: 12 };

export function repXp(kind: ItemKind, verdict: RepVerdict, combo: number, assisted = false): number {
	if (verdict === "wrong") return 0;
	const base = verdict === "accents" || assisted ? Math.ceil(XP_FOR[kind] / 2) : XP_FOR[kind];
	const bonus = combo >= 3 ? Math.min(10, (combo - 2) * 2) : 0;
	return base + bonus;
}

const LESSON_BONUS = 20;
const PERFECT_BONUS = 15;

export interface LessonScore {
	xp: number;
	correct: number;
	total: number;
	perfect: boolean;
}

export function lessonScore(
	reps: readonly { kind: ItemKind; verdict: RepVerdict; assisted?: boolean }[],
	mode: "lesson" | "blitz",
): LessonScore {
	let combo = 0;
	let xp = 0;
	let correct = 0;
	for (const r of reps) {
		if (r.verdict === "wrong") combo = 0;
		else {
			combo++;
			correct++;
		}
		xp += repXp(r.kind, r.verdict, combo, r.assisted);
	}
	const total = reps.length;
	const perfect = total > 0 && reps.every((r) => r.verdict === "exact");
	if (mode === "lesson" && total > 0) xp += LESSON_BONUS + (perfect ? PERFECT_BONUS : 0);
	return { xp, correct, total, perfect };
}

export const LESSONS_TO_COMPLETE = 3;
const COMPLETE_ACCURACY = 0.8;
export function unitDone(lessons: number, accuracy: number | null): boolean {
	if (lessons >= LESSONS_TO_COMPLETE * 2) return true;
	return lessons >= LESSONS_TO_COMPLETE && (accuracy ?? 0) >= COMPLETE_ACCURACY;
}
export function unitProgress(lessons: number, accuracy: number | null): number {
	if (unitDone(lessons, accuracy)) return 1;
	return Math.min(lessons / LESSONS_TO_COMPLETE, 0.9);
}

const LEVEL_STEPS = [1, 3, 6, 10, 15];
export function unitLevel(lessons: number): number {
	return LEVEL_STEPS.filter((s) => lessons >= s).length;
}
function addDays(key: string, n: number): string {
	const d = new Date(`${key}T12:00:00Z`);
	d.setUTCDate(d.getUTCDate() + n);
	return d.toISOString().slice(0, 10);
}

export const DAYS_IN_WEEK = 7;

export function streakOf(
	activeDays: ReadonlySet<string>,
	today: string,
	restAllowance = 1,
): { days: number; restUsed: boolean; activeToday: boolean } {
	const activeToday = activeDays.has(today);
	const yesterday = addDays(today, -1);
	let cursor = activeToday ? today : yesterday;
	let days = 0;
	let restUsed = false;
	for (let guard = 0; guard < 3660; guard++) {
		if (activeDays.has(cursor)) {
			days++;
			cursor = addDays(cursor, -1);
			continue;
		}
		let misses = 0;
		for (let k = 0; k < DAYS_IN_WEEK; k++) if (!activeDays.has(addDays(cursor, -k))) misses++;
		if ((days > 0 || cursor === yesterday) && misses <= restAllowance) {
			restUsed = true;
			cursor = addDays(cursor, -1);
			continue;
		}
		break;
	}
	return { days, restUsed: days > 0 && restUsed, activeToday };
}

export function xpLevel(xp: number): { level: number; into: number; span: number } {
	let level = 1;
	let need = 100;
	let left = Math.max(0, xp);
	while (left >= need) {
		left -= need;
		level++;
		need += 50;
	}
	return { level, into: left, span: need };
}
