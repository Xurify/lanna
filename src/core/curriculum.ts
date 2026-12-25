import { allUnits, unitDone, isUnitId, unitInfo, type UnitId } from "./lesson.ts";
import { LISTEN_MINUTES } from "./listen.ts";
import { readingFirst, practiceFocus } from "./practice-week.ts";
import type { StrandDay } from "./strands.ts";
import type { ArcStepId, ArcStepState } from "./arc.ts";
import { perCourse, type Course } from "./course.ts";
import { chapterStoriesFor } from "./chapter-stories.ts";
import { getSoundsForLanguage } from "./sounds.ts";

export type Cefr = "A1" | "A2" | "B1" | "B2" | "C1";
export const CEFR_ORDER: Cefr[] = ["A1", "A2", "B1", "B2", "C1"];

export const GUIDED_HOURS: Record<Cefr, number> = { A1: 90, A2: 200, B1: 400, B2: 650, C1: 950 };

export type StageId = "a1" | "a2" | "b1" | "b2";

export interface Stage {
	id: StageId;
	level: Cefr;
	title: string;
	blurb: string;
}

export const STAGES: Stage[] = [
	{
		id: "a1",
		level: "A1",
		title: "Foundations",
		blurb: "Introduce yourself, order, ask the way, talk about family and your day.",
	},
	{
		id: "a2",
		level: "A2",
		title: "Getting around",
		blurb: "Shop, make appointments, describe people and plans, tell what happened.",
	},
	{
		id: "b1",
		level: "B1",
		title: "Independence",
		blurb: "Tell stories, give opinions, deal with offices, read simple news.",
	},
	{
		id: "b2",
		level: "B2",
		title: "Argument",
		blurb: "Argue a point, follow film and news, write a formal email, feel the register.",
	},
];

export type CurriculumKind = "drill" | "words" | "tutor" | "goal" | "story" | "sound";

export interface CurriculumUnit {
	id: string;
	kind: CurriculumKind;
	title: string;
	tagline: string;
	glyph: string;
	node?: string;
	requires?: string[];
	brief?: string;
	scene?: string;
	lessonsToComplete?: number;
	slovakTerm?: string;
	grammarTerm?: string;
}

export function bareUnitTitle(title: string): string {
	return title.replace(/^(Grammar|Words|Tutor|Goal|Story|Sound):\s*/, "");
}

const drill = (id: UnitId, extra: Partial<CurriculumUnit> = {}): CurriculumUnit => {
	const u = allUnits().find((x) => x.id === id);
	if (!u) throw new Error(`curriculum: no lesson unit "${id}"`);
	const prefix = u.kind === "words" ? "Words" : "Grammar";
	const rawTitle = bareUnitTitle(u.title);
	return {
		id,
		kind: u.kind === "words" ? "words" : "drill",
		title: `${prefix}: ${rawTitle}`,
		tagline: u.tagline,
		glyph: u.glyph,
		node: u.node,
		...(u.band ? { lessonsToComplete: 20 } : {}),
		...(u.slovakTerm ? { slovakTerm: u.slovakTerm } : {}),
		...(u.grammarTerm ? { grammarTerm: u.grammarTerm } : {}),
		...extra,
	};
};

const tutor = (
	id: string,
	title: string,
	tagline: string,
	glyph: string,
	node: string | undefined,
	brief: string,
	extra: Partial<CurriculumUnit> = {},
): CurriculumUnit => {
	const rawTitle = bareUnitTitle(title);
	return {
		id,
		kind: "tutor",
		title: `Tutor: ${rawTitle}`,
		tagline,
		glyph,
		node,
		brief,
		...extra,
	};
};

const goal = (
	id: string,
	title: string,
	tagline: string,
	node: string | undefined,
	scene: string | undefined,
	extra: Partial<CurriculumUnit> = {},
): CurriculumUnit => {
	const rawTitle = bareUnitTitle(title);
	return {
		id,
		kind: "goal",
		title: `Goal: ${rawTitle}`,
		tagline,
		glyph: "flag",
		node,
		...(scene ? { scene } : {}),
		...extra,
	};
};

const slovakCurriculum = (): CurriculumUnit[] => [
	drill("words"),
	drill("lx-greetings"),
	tutor(
		"sounds",
		"Sounds and spelling",
		"dĺžeň, mäkčeň, stress on the first syllable",
		"ear",
		"n_seed_ph_spelling",
		"Slovak sounds and spelling: stress on the first syllable, the dĺžeň (length changes meaning: pas/pás), the mäkčeň and soft d t n l before e and i, and the rhythmic law. Give every example as a say: span so I can hear it, then test me on hearing and spelling them.",
		{ slovakTerm: "Hláskoslovie a pravopis", grammarTerm: "Phonetics & orthography" },
	),
	drill("lx-questions"),
	drill("present"),
	tutor(
		"vykanie",
		"You and you: ty, vy",
		"Polite vy and dropping the pronoun",
		"handshake",
		"n_seed_pr_vykanie",
		"Personal pronouns and vykanie: when Slovak drops the pronoun (robím, not ja robím), and when to say ty or vy and the matching verb forms (Ako sa máš? vs Ako sa máte?), including Vy with a capital in writing.",
		{ slovakTerm: "Vykanie a tykanie", grammarTerm: "Formal vs informal address" },
	),
	drill("pairs-hello"),
	goal(
		"can-introduce",
		"Can introduce myself",
		"Volám sa… Som z Estónska. Odkiaľ ste?",
		"n_seed_can_introduce",
		"colleague",
		{ slovakTerm: "Predstavenie sa", grammarTerm: "Can-Do: Introduce yourself" },
	),

	tutor(
		"byt",
		"To be: som, si, je",
		"byť in the present, and nie som",
		"smile",
		"n_seed_cop_byt",
		"byť in the present: som, si, je, sme, ste, sú, the negative nie som / nie je, and dropping the pronoun (Som doma). Drill me with short sentences about where I am, what I am and what I am not.",
		{ slovakTerm: "Sloveso byť", grammarTerm: "Present copula 'byť'" },
	),
	drill("lx-core-verbs"),
	drill("acc-fem"),
	drill("lx-drinks"),
	drill("lx-cafe"),
	drill("lx-food"),
	drill("modal-inf", { requires: ["present"] }),
	tutor(
		"numbers-basic",
		"Numbers 1–100 and prices",
		"jeden, dva, tri… Koľko to stojí?",
		"hash",
		"n_seed_lx_numbers",
		"Numbers 1 to 100, prices in euros and cents (dve eurá, päť eur, jedno euro päťdesiat), and the question Koľko to stojí? Drill me on hearing and saying prices.",
		{ slovakTerm: "Základné číslovky", grammarTerm: "Numbers 1–100 & prices" },
	),
	drill("pairs-cafe"),
	goal("can-order", "Can order in a café", "Dám si kávu, prosím. Zaplatím.", "n_seed_can_order", "cafe", {
		slovakTerm: "Objednávka v kaviarni",
		grammarTerm: "Can-Do: Order in a café",
	}),

	drill("loc"),
	drill("pairs-town"),
	drill("lx-city"),
	drill("lx-directions"),
	drill("kam-kde", { requires: ["loc", "acc-fem"] }),
	drill("lx-transport"),
	tutor(
		"questions",
		"Asking questions",
		"Kde? Kedy? Prečo? and yes/no questions",
		"message-circle-question",
		"n_seed_questions",
		"Asking questions in Slovak: question words (kto, čo, kde, kam, kedy, prečo, ako, koľko, aký, ktorý), yes/no questions by intonation and word order, and short answers. Make me ask you questions about a picture you describe.",
		{ slovakTerm: "Tvorenie otázok", grammarTerm: "Interrogative syntax" },
	),
	goal("can-directions", "Can ask the way", "Prepáčte, kde je stanica?", "n_seed_can_directions", "way", {
		slovakTerm: "Pýtanie sa na cestu",
		grammarTerm: "Can-Do: Ask the way",
	}),

	drill("acc-people"),
	drill("pairs-family"),
	drill("gen"),
	tutor(
		"gender-this-my",
		"Gender, this and mine",
		"ten / tá / to, môj / moja / moje",
		"tag",
		"n_seed_gender",
		"Reading a noun's gender from its ending, and matching ten/tá/to and the possessives môj/moja/moje, tvoj, náš, váš (and the invariable jeho/jej/ich) to it. Drill me with mixed nouns.",
		{ slovakTerm: "Gramatický rod a zámená", grammarTerm: "Gender & possessives" },
	),
	drill("lx-family"),
	drill("lx-people"),
	drill("lx-home"),
	goal("can-family", "Can talk about family", "Mám brata a dve sestry.", "n_seed_can_family", "family", {
		slovakTerm: "Rodina a vzťahy",
		grammarTerm: "Can-Do: Talk about family",
	}),

	drill("ins"),
	drill("pairs-everyday"),
	drill("adj"),
	drill("lx-time"),
	drill("lx-weekdays"),
	drill("lx-routine"),
	drill("lx-meals"),
	drill("lx-colours"),
	goal(
		"can-describe-day",
		"Can describe my day",
		"Ráno vstávam o siedmej, potom idem do práce…",
		undefined,
		"colleague",
		{ slovakTerm: "Denný režim", grammarTerm: "Can-Do: Describe your day" },
	),

	drill("past"),
	drill("dat"),
	drill("lx-shopping"),
	tutor(
		"byt-past",
		"Was and were",
		"bol som, bola si, boli sme",
		"history",
		"n_seed_v_byt_past",
		"byť in the past: bol/bola/bolo/boli with som/si/sme/ste, and the negative nebol som. Then mix it with other past-tense verbs in short stories about yesterday.",
		{ slovakTerm: "Minulý čas slovesa byť", grammarTerm: "Past copula 'byť'" },
	),
	drill("pairs-yesterday"),
	goal(
		"can-tell-day",
		"Can tell what I did",
		"Včera som išiel do práce a večer som čítal.",
		"n_seed_can_tell_day",
		"family",
		{ slovakTerm: "Rozprávanie o včerajšku", grammarTerm: "Can-Do: Tell what you did" },
	),

	drill("present-ujem"),
	drill("pairs-health"),
	drill("lx-body"),
	drill("lx-health"),
	tutor(
		"reflexive",
		"sa and si",
		"Volám sa, umývam si ruky",
		"repeat",
		"n_seed_v_reflexive",
		"Reflexive verbs with sa and si: which verbs take sa (volať sa, učiť sa, báť sa), when si marks doing something to oneself (umývam si ruky), and where sa/si sit in the sentence (second position). Estonian has no reflexive particle, so show me the contrast with ennast/endale.",
		{ slovakTerm: "Zvratné slovesá (sa / si)", grammarTerm: "Reflexive verbs" },
	),
	goal(
		"can-appointment",
		"Can make an appointment",
		"Máte čas v piatok o piatej?",
		"n_seed_can_appointment",
		"doctor",
		{ slovakTerm: "Dohodnutie termínu", grammarTerm: "Can-Do: Make an appointment" },
	),

	drill("numbers"),
	drill("pairs-shopping"),
	drill("plural"),
	drill("lx-clothes"),
	drill("cond"),
	goal("can-shop", "Can shop for food", "Prosím si kilo jabĺk. Koľko to stojí?", "n_seed_can_shop", "shop", {
		slovakTerm: "Nákup potravín",
		grammarTerm: "Can-Do: Shop for food",
	}),

	drill("present-em"),
	drill("pairs-plans"),
	drill("lx-seasons"),
	drill("lx-weather"),
	drill("lx-when"),
	tutor(
		"future",
		"Talking about later",
		"budem robiť / urobím",
		"calendar-clock",
		"n_seed_v_future",
		"The future: budem + imperfective infinitive (budem čítať) versus the perfective present with future meaning (prečítam). Compare with the Estonian present-for-future (homme loen). Drill me on choosing between budem robiť and urobím in plans for the weekend.",
		{ slovakTerm: "Budúci čas", grammarTerm: "Future tense" },
	),
	goal("can-plan", "Can make plans", "Cez víkend pôjdeme na výlet, ak bude pekne.", undefined, "colleague", {
		slovakTerm: "Plánovanie",
		grammarTerm: "Can-Do: Make plans",
	}),

	drill("motion"),
	drill("pairs-moving"),
	drill("core-verbs"),
	drill("lx-motion"),
	drill("lx-where"),
	tutor(
		"aspect",
		"Aspect: robiť vs urobiť",
		"The pair every verb comes in",
		"git-compare",
		"n_seed_aspect",
		"Verbal aspect: imperfective (process, habit: robiť, písať, čítať) versus perfective (one completed act: urobiť, napísať, prečítať), how perfectives are made (prefix, or a suffix change like dať/dávať), and how Estonian shows the same difference with total vs partial objects (lugesin raamatut / lugesin raamatu läbi). Drill me with pairs in the past tense.",
		{ slovakTerm: "Vid (dokonavý a nedokonavý)", grammarTerm: "Verbal aspect" },
	),
	tutor(
		"imperative",
		"Commands and requests",
		"Rob! Robte! Poď sem!",
		"megaphone",
		"n_seed_imperative",
		"The imperative: the ty form (rob, píš, poď), the vy/plural form (robte, píšte, poďte), the my form (poďme), negative commands with the imperfective (nerob to!), and the soft forms with prosím. Drill me with requests in a shop, at home and on the street.",
		{ slovakTerm: "Rozkazovací spôsob", grammarTerm: "Imperative mood" },
	),
	goal("can-travel", "Can travel by train", "Jeden lístok do Košíc, prosím. Mešká vlak?", undefined, "way", {
		slovakTerm: "Cestovanie vlakom",
		grammarTerm: "Can-Do: Travel by train",
	}),

	drill("adj-cases", { requires: ["adj"] }),
	drill("pairs-people"),
	drill("lx-feelings"),
	drill("lx-describe-people"),
	drill("lx-describe-things"),
	drill("clitics"),
	tutor(
		"pron-cases",
		"Me, you, him: pronoun cases",
		"ma / mňa, mi / mne, ho / jeho",
		"user-round",
		"n_seed_pron_cases",
		"Personal pronouns in the cases: the short forms (ma, ťa, ho, ju, mi, ti, mu, jej, nás, vás, ich, im) in second position, the long forms (mňa, teba, jeho, mne, tebe) after prepositions and for emphasis. Drill me on choosing the form from the verb or preposition.",
		{ slovakTerm: "Pády osobných zámen", grammarTerm: "Pronoun cases" },
	),
	tutor(
		"liking",
		"Liking things",
		"mám rád, rada čítam, páči sa mi",
		"heart",
		"n_seed_rad",
		"Three ways to like: mám rád/rada + accusative (mám rád kávu), rád/rada + verb (rád čítam), and páči sa mi + nominative (páči sa mi Bratislava), with the gender of rád/rada. Drill me on all three.",
		{ slovakTerm: "Vyjadrovanie záľub", grammarTerm: "Expressing preferences" },
	),
	goal("can-describe-people", "Can describe people", "Môj brat je vysoký a trochu lenivý.", undefined, "family", {
		slovakTerm: "Opis osôb",
		grammarTerm: "Can-Do: Describe people",
	}),

	drill("lx-work"),
	drill("lx-school"),
	drill("lx-hobbies"),
	drill("words-300"),
	tutor(
		"negation",
		"Saying no",
		"ne- on the verb, nikto nič nikdy",
		"ban",
		"n_seed_v_neg",
		"Negation: ne- written together with the verb (nerobím, nemám), nie som / nie je for byť, and double negation with nikto, nič, nikdy, nikde (Nikto nič nevie). Drill me on turning sentences negative.",
		{ slovakTerm: "Zápor", grammarTerm: "Negation" },
	),
	tutor(
		"time-dates",
		"Time and dates",
		"o siedmej, v piatok, piateho mája",
		"clock",
		"n_seed_time",
		"Telling the time (Je sedem hodín. O pol ôsmej. O štvrť na deväť.), days (v pondelok), months and dates with the genitive (piateho mája), and the question Kedy? Drill me on hearing and saying times and dates.",
		{ slovakTerm: "Čas a dátumy", grammarTerm: "Time and dates" },
	),
	tutor(
		"word-order",
		"Word order",
		"New information last",
		"arrow-right-left",
		"n_seed_word_order",
		"Slovak word order: the sentence is free but not random — known information first, new information last, clitics in second position. Give me pairs of sentences that differ only in order and make me say which question each answers.",
		{ slovakTerm: "Slovosled", grammarTerm: "Word order" },
	),
	drill("pairs-work"),
	goal("can-interview", "Can talk about my work", "Pracujem ako… Študoval som…", undefined, "colleague", {
		slovakTerm: "Rozhovor o práci",
		grammarTerm: "Can-Do: Talk about work",
	}),

	drill("cases-mix"),
	drill("pairs-stories"),
	drill("words-600"),
	tutor(
		"verb-prefixes",
		"Verb prefixes",
		"prísť, odísť, prejsť, vojsť",
		"route",
		"n_seed_motion",
		"Prefixes on verbs of motion and others: pri- (arrive), od- (leave), pre- (across/through), vy- (out), vo- (in), do- (reach), roz- (apart), and how a prefix also makes the verb perfective. Drill me with one scene told with ísť plus prefixes.",
		{ slovakTerm: "Slovesné predpony", grammarTerm: "Verb prefixes" },
	),
	tutor(
		"narration",
		"Telling what happened",
		"Past tense with aspect, step by step",
		"book-open",
		"n_seed_aspect",
		"Narrating in the past: perfective verbs move the story forward (prišiel, otvoril, povedal), imperfectives set the scene (svietilo slnko, ľudia sedeli). Give me a six-picture story in English and have me tell it in Slovak one line at a time, prompting the aspect before you correct.",
		{ slovakTerm: "Rozprávanie v minulosti", grammarTerm: "Narrating past events" },
	),
	goal("can-narrate", "Can tell a story", "Minulý víkend sa mi stalo niečo zvláštne…", undefined, "family", {
		slovakTerm: "Príbeh",
		grammarTerm: "Can-Do: Tell a story",
	}),

	drill("verbs-mix"),
	drill("pairs-opinions"),
	drill("lx-thinking"),
	drill("lx-speaking"),
	tutor(
		"relative",
		"Which and that: ktorý",
		"Relative clauses and commas",
		"link",
		undefined,
		"Relative clauses with ktorý/ktorá/ktoré, which take the case their own clause needs (muž, ktorého poznám; kniha, o ktorej hovoríš), plus čo and kde, and the comma rule. Drill me on joining two sentences into one.",
		{ slovakTerm: "Prívlastkové vety (ktorý)", grammarTerm: "Relative clauses" },
	),
	tutor(
		"reported",
		"že, aby, keby",
		"Saying what people said and wanted",
		"quote",
		undefined,
		"Subordinate clauses: že (that), aby (so that / want someone to, with the -l form), keby (if, unreal), či (whether). Drill me on turning quotes into reported speech and wishes.",
		{ slovakTerm: "Vedľajšie vety (že, aby, keby)", grammarTerm: "Reported speech & clauses" },
	),
	tutor(
		"comparatives",
		"More and most",
		"väčší, lepší, najkrajší",
		"trending-up",
		undefined,
		"Comparatives and superlatives of adjectives and adverbs: -ší/-ejší, naj-, the irregular ones (dobrý–lepší–najlepší, zlý–horší, veľký–väčší, malý–menší), and ako / než after a comparative. Drill me on comparing things.",
		{ slovakTerm: "Stupňovanie prídavných mien", grammarTerm: "Comparatives & superlatives" },
	),
	goal("can-opinion", "Can give an opinion", "Myslím si, že… Súhlasím, ale…", undefined, "colleague", {
		slovakTerm: "Vyjadrenie názoru",
		grammarTerm: "Can-Do: Express opinions",
	}),

	tutor(
		"plural-cases",
		"Plural in every case",
		"s kamarátmi, v mestách, bez peňazí",
		"layers",
		"n_seed_gen_pl",
		"The plural across the cases: genitive (domov, žien, miest, peňazí), dative -om, locative -och, instrumental -ami/-mi, and the adjective plural endings -ých/-ým/-ými. Drill me with prepositions that pick the case.",
		{ slovakTerm: "Pády v množnom čísle", grammarTerm: "Plural in all cases" },
	),
	drill("lx-admin"),
	drill("lx-tech"),
	drill("lx-languages"),
	drill("words-1000"),
	tutor(
		"phone-email",
		"On the phone, in an email",
		"Dobrý deň, volám kvôli…",
		"phone",
		undefined,
		"Phone calls and short emails: opening and closing phrases, vykanie, asking for a person, leaving a message, and a formal email's shape (Vážená pani / S pozdravom). Run a phone call with me, then have me write a five-line email and correct it.",
		{ slovakTerm: "Telefonát a email", grammarTerm: "Formal phone & email" },
	),
	drill("pairs-offices"),
	goal("can-complain", "Can sort out a problem", "Objednal som si…, ale prišlo niečo iné.", undefined, "shop", {
		slovakTerm: "Riešenie reklamácie",
		grammarTerm: "Can-Do: Solve problems",
	}),

	drill("lx-nature"),
	drill("lx-animals"),
	drill("words-1500"),
	tutor(
		"participles",
		"Participles and verbal nouns",
		"robený, robiac, robenie",
		"file-text",
		undefined,
		"Passive participles (-ný/-tý: napísaný, otvorený), the verbal noun (-nie/-tie: čítanie, bývanie), and the adverbial participle (-úc/-iac) you meet in writing. Show me each in real headlines and make me rewrite active sentences with them.",
		{ slovakTerm: "Príčastia a prechodníky", grammarTerm: "Participles & verbal nouns" },
	),
	drill("pairs-world"),
	goal("can-read-news", "Can read simple news", "A short article, understood and retold", undefined, "news", {
		slovakTerm: "Čítanie správ",
		grammarTerm: "Can-Do: Read simple news",
	}),

	drill("words-2000"),
	tutor(
		"passive",
		"The passive and 'one does'",
		"Bolo rozhodnuté. Hovorí sa, že…",
		"shield",
		undefined,
		"The passive voice with byť + participle, the reflexive passive (hovorí sa, predáva sa), and impersonal constructions (treba, dá sa, možno). Drill me on turning active sentences into each kind and on choosing the natural one.",
	),
	tutor(
		"cond-past",
		"Would have",
		"Bol by som prišiel, keby…",
		"rewind",
		"n_seed_conditional",
		"The past conditional (bol by som prišiel) and unreal conditions with keby, plus the modal shades of mal by som / mohol by som. Drill me with regrets and advice.",
	),
	tutor(
		"numerals-full",
		"Numbers in every case",
		"s dvoma kamarátmi, o piatich hodinách",
		"calculator",
		"n_seed_numerals",
		"Numerals in the oblique cases (dvoch/dvom/dvoma, piatich/piatim/piatimi), ordinals and dates (dvadsiateho prvého), collective numerals (dvaja, traja for men), fractions and percentages. Drill me on prices, dates and statistics.",
	),
	drill("pairs-nuance"),
	goal("can-write-formal", "Can write a formal email", "Vážený pán…, obraciam sa na Vás…", undefined, "flat"),

	tutor(
		"idioms",
		"Idioms and set phrases",
		"mať niečo na háku, byť v siedmom nebi",
		"sparkles",
		undefined,
		"Common Slovak idioms and collocations in context: give me ten at a time in short dialogues, check I can guess them, then have me use each in a sentence of my own.",
	),
	tutor(
		"colloquial",
		"Standard and street",
		"spisovná slovenčina vs hovorová",
		"mic",
		undefined,
		"Register: standard (spisovná) versus colloquial Slovak and Bratislava usage (čo robíš → čo robíš, že?, dobre → fajn, veľmi → strašne), when each is right, and words that mark a text as formal. Give me lines to shift between registers.",
	),
	tutor(
		"connectors",
		"Connecting ideas",
		"hoci, preto, napriek tomu, pokiaľ",
		"git-merge",
		undefined,
		"Connectors and conjunctions for argument: preto, lebo, hoci, napriek tomu, pokiaľ, kým, zatiaľ čo, teda, jednak… jednak, and how they shape word order. Make me argue a point for and against in eight sentences using them.",
	),
	drill("words-3000"),
	drill("pairs-register"),
	goal("can-debate", "Can argue a point", "Na jednej strane…, na druhej strane…", undefined, "colleague"),

	tutor(
		"reading",
		"Reading the news",
		"An article a day, discussed in Slovak",
		"newspaper",
		undefined,
		"Pick a short real-style Slovak news article (write one at B2 level, 150 words) on a topic I choose, let me read it, then ask me five comprehension and two opinion questions in Slovak, correcting form slips only after I answer.",
	),
	tutor(
		"listening-film",
		"Film and radio",
		"Following fast speech",
		"film",
		undefined,
		"Fast listening: read me, in say: spans at natural speed, a two-minute dialogue with colloquial speech and interruptions; then ask what happened, who wanted what, and the exact phrases used. Repeat the hard lines slower only on request.",
	),
	tutor(
		"writing",
		"Writing at length",
		"A 150-word text, corrected",
		"pen-line",
		undefined,
		"Writing: give me a prompt (a complaint, a story, an opinion piece), have me write about 150 words in Slovak, then correct it in three passes: cases and agreement, aspect and tense, then style and register, explaining each change in one line.",
	),
	drill("pairs-media"),
	goal("can-follow-media", "Can follow Slovak media", "News, film and a podcast, understood", undefined, "film"),
];

interface Chapter {
	id: string;
	stage: StageId;
	title: string;
	tagline: string;
	units: string[];
}

function chapter(
	map: readonly CurriculumUnit[],
	id: string,
	stage: StageId,
	title: string,
	tagline: string,
	from: string,
	to: string,
): Chapter {
	const a = map.findIndex((u) => u.id === from);
	const b = map.findIndex((u) => u.id === to);
	if (a < 0 || b < a) throw new Error(`curriculum: bad chapter ${id}`);
	return { id, stage, title, tagline, units: map.slice(a, b + 1).map((u) => u.id) };
}

const slovakChapters = (map: readonly CurriculumUnit[]): Chapter[] => [
	chapter(map, "hello", "a1", "Hello", "Sounds, greetings and the present tense", "words", "can-introduce"),
	chapter(map, "cafe", "a1", "At the café", "To be, to want, the object case, ordering", "byt", "can-order"),
	chapter(map, "town", "a1", "In town", "Where and where to", "loc", "can-directions"),
	chapter(map, "family", "a1", "Family", "People and animals as objects, genitive, gender", "acc-people", "can-family"),
	chapter(map, "everyday", "a1", "Every day", "With, adjectives, time and routine", "ins", "can-describe-day"),
	chapter(map, "yesterday", "a1", "Yesterday", "The past tense and the dative", "past", "can-tell-day"),
	chapter(map, "health", "a2", "Health and body", "-ujem verbs, reflexives", "present-ujem", "can-appointment"),
	chapter(map, "shopping", "a2", "Shopping", "Numbers, plural, would like", "numbers", "can-shop"),
	chapter(map, "plans", "a2", "Plans and weather", "-em verbs and the future", "present-em", "can-plan"),
	chapter(map, "moving", "a2", "Moving around", "Motion, aspect, commands", "motion", "can-travel"),
	chapter(
		map,
		"people",
		"a2",
		"People and feelings",
		"Adjective cases, pronouns, clitics",
		"adj-cases",
		"can-describe-people",
	),
	chapter(map, "work", "a2", "Work and school", "Negation, time, word order", "lx-work", "can-interview"),
	chapter(map, "stories", "b1", "Telling stories", "All cases mixed, prefixes, narration", "cases-mix", "can-narrate"),
	chapter(
		map,
		"opinions",
		"b1",
		"Opinions",
		"Relative clauses, reported speech, comparison",
		"verbs-mix",
		"can-opinion",
	),
	chapter(
		map,
		"offices",
		"b1",
		"Dealing with offices",
		"Plural cases, forms, phone and email",
		"plural-cases",
		"can-complain",
	),
	chapter(map, "world", "b1", "The wider world", "Participles, nature, 1,500 words", "lx-nature", "can-read-news"),
	chapter(map, "nuance", "b2", "Nuance", "Passive, past conditional, numerals", "words-2000", "can-write-formal"),
	chapter(map, "register", "b2", "Register and idiom", "Idioms, street Slovak, connectors", "idioms", "can-debate"),
	chapter(map, "media", "b2", "Media", "Reading, listening, writing at length", "reading", "can-follow-media"),
];

function withStories<T>(ids: readonly T[], idOf: (x: T) => string, language: string, make: (id: string) => T): T[] {
	const out = [...ids];
	for (const story of chapterStoriesFor(language)) {
		const anchor = story.after.map((a) => out.findIndex((x) => idOf(x) === a)).find((i) => i >= 0);
		if (anchor !== undefined) out.splice(anchor + 1, 0, make(story.id));
	}
	return out;
}

function withSounds(units: CurriculumUnit[]): CurriculumUnit[] {
	const out = [...units];
	for (const sound of getSoundsForLanguage("slovak")) {
		const chapter = slovakChapters(out).find((c) => c.id === sound.chapter);
		const goal = chapter?.units.at(-1);
		const at = goal ? out.findIndex((u) => u.id === goal) : -1;
		if (at >= 0)
			out.splice(at, 0, {
				id: sound.id,
				kind: "sound",
				title: `Sound: ${sound.title}`,
				tagline: "Hear the difference, then say it",
				glyph: "ear",
			});
	}
	return out;
}

function storyUnit(language: string, id: string): CurriculumUnit {
	const story = chapterStoriesFor(language).find((s) => s.id === id)!;
	return { id, kind: "story", title: story.title, tagline: story.tagline, glyph: "book-open" };
}

function courseCurriculum(course: Course): CurriculumUnit[] {
	const units = new Set(course.units.map((u) => u.id));
	const tutors = new Map(course.tutors.map((t) => [t.id, t]));
	const goals = new Map(course.goals.map((g) => [g.id, g]));
	const out: CurriculumUnit[] = [drill("words")];
	for (const ch of course.chapters) {
		for (const id of ch.units) {
			const t = tutors.get(id);
			const g = goals.get(id);
			if (units.has(id)) out.push(drill(id as UnitId));
			else if (t) out.push(tutor(t.id, t.title, t.tagline, t.glyph, undefined, t.brief));
			else if (g) out.push(goal(g.id, g.title, g.tagline, undefined, g.scene));
		}
	}
	return withStories(
		out,
		(u) => u.id,
		course.language,
		(id) => storyUnit(course.language, id),
	);
}

function courseChapters(course: Course): Chapter[] {
	const chapters = course.chapters.map((c, i) => ({
		id: c.id,
		stage: c.stage,
		title: c.title,
		tagline: c.tagline,
		units: i === 0 ? ["words", ...c.units] : [...c.units],
	}));
	for (const story of chapterStoriesFor(course.language)) {
		for (const anchor of story.after) {
			const ch = chapters.find((c) => c.units.includes(anchor));
			if (!ch) continue;
			ch.units.splice(ch.units.indexOf(anchor) + 1, 0, story.id);
			break;
		}
	}
	return chapters;
}

export const curriculumUnits = perCourse((course): CurriculumUnit[] =>
	course
		? courseCurriculum(course)
		: withSounds(
				withStories(
					slovakCurriculum(),
					(u) => u.id,
					"slovak",
					(id) => storyUnit("slovak", id),
				),
			),
);

export const allChapters = perCourse((course): Chapter[] =>
	course ? courseChapters(course) : slovakChapters(curriculumUnits()),
);

export function curriculumUnit(id: string): CurriculumUnit | undefined {
	return curriculumUnits().find((u) => u.id === id);
}

export interface UnitEvidence {
	lessons: number;
	reps: number;
	correct: number;
	placed?: boolean;
}

export type UnitStatus = "locked" | "open" | "started" | "skipped" | "done";

export type SkippedBy = "placement" | "exam";

export interface UnitState {
	id: string;
	kind: CurriculumKind;
	title: string;
	tagline: string;
	glyph: string;
	status: UnitStatus;
	skippedBy?: SkippedBy;
	lessons: number;
	reps: number;
	accuracy: number | null;
	progress: number;
	scene?: string;
	needs?: string;
	slovakTerm?: string;
	grammarTerm?: string;
}

export interface ChapterState {
	id: string;
	stage: StageId;
	title: string;
	tagline: string;
	open: boolean;
	done: boolean;
	cleared: boolean;
	needs?: string;
	doneCount: number;
	total: number;
	units: UnitState[];
}

export interface CurriculumState {
	chapters: ChapterState[];
	current: string;
	level: Cefr;
	levelProgress: number;
	done: number;
	total: number;
}

export interface ChapterGate {
	opened: string[];
	finished: string[];
}

export interface CurriculumOptions {
	startChapter?: string;
	gate?: ChapterGate;
	passedExams?: ReadonlySet<string>;
	hasExam?: (chapterId: string) => boolean;
}

export const TUTOR_SESSIONS = 2;
const TEST_OUT_ACCURACY = 0.95;
const CHAPTER_SLACK = 2;

function unitProgressOf(
	u: CurriculumUnit,
	e: UnitEvidence | undefined,
	lessonsToComplete: number,
): { done: boolean; progress: number } {
	const lessons = e?.lessons ?? 0;
	const accuracy = e && e.reps > 0 ? e.correct / e.reps : null;
	if (u.kind === "story" || u.kind === "sound") return { done: lessons >= 1, progress: Math.min(1, lessons) };
	if (u.kind === "tutor") return { done: lessons >= TUTOR_SESSIONS, progress: Math.min(1, lessons / TUTOR_SESSIONS) };
	if (u.lessonsToComplete)
		return { done: lessons >= lessonsToComplete, progress: Math.min(1, lessons / lessonsToComplete) };
	if (e?.placed && lessons === 0 && e.reps >= 2 && e.correct === e.reps) return { done: true, progress: 1 };
	const aced = lessons >= 1 && (e?.reps ?? 0) >= 10 && (accuracy ?? 0) >= TEST_OUT_ACCURACY;
	const done = aced || unitDone(lessons, accuracy);
	const progress = done ? 1 : Math.min(0.9, lessons / 3);
	return { done, progress };
}

export function countsTowardChapter(u: Pick<CurriculumUnit, "kind">): boolean {
	return u.kind !== "goal" && u.kind !== "story" && u.kind !== "sound";
}

export function curriculumState(
	evidence: Record<string, UnitEvidence | undefined>,
	target: Cefr = "B2",
	opts: CurriculumOptions = {},
): CurriculumState {
	const targetIdx = CEFR_ORDER.indexOf(target);
	const startIdx = Math.max(
		0,
		allChapters().findIndex((c) => c.id === opts.startChapter),
	);
	const doneSet = new Set<string>();
	const chapters: ChapterState[] = [];
	const { gate, hasExam = () => true } = opts;
	const isGateOpened = new Set(gate?.opened);
	const isGateFinished = new Set(gate?.finished);
	let opensNext = true;
	let previous: ChapterState | undefined;
	let current: string | undefined;
	let done = 0;
	let total = 0;
	for (const [chIdx, ch] of allChapters().entries()) {
		const stage = STAGES.find((s) => s.id === ch.stage)!;
		const inTarget = CEFR_ORDER.indexOf(stage.level) <= targetIdx;
		const skippedChapter = chIdx < startIdx;
		const open: boolean = opensNext || skippedChapter || isGateOpened.has(ch.id);
		const testedOut = !!gate && (opts.passedExams?.has(ch.id) ?? false);
		const chapterNeeds = open
			? undefined
			: gate
				? previous!.open && hasExam(previous!.id)
					? `Pass the “${previous!.title}” exam to open this chapter`
					: `Opens after “${previous!.title}”`
				: `Opens when “${ch.title}” opens`;
		const units: UnitState[] = [];
		let doneCount = 0;
		const countable = ch.units.filter((id) => countsTowardChapter(curriculumUnit(id)!)).length;
		for (const id of ch.units) {
			const u = curriculumUnit(id)!;
			const e = evidence[id];
			const lessons = e?.lessons ?? 0;
			const accuracy = e && e.reps > 0 ? e.correct / e.reps : null;
			let status: UnitStatus;
			let skippedBy: SkippedBy | undefined;
			let progress: number;
			let needs: string | undefined;
			if (u.kind === "goal") {
				const reached = open && (doneCount >= countable || isGateFinished.has(ch.id));
				status = reached ? (units.some((x) => x.status === "skipped") ? "skipped" : "done") : "locked";
				progress = countable > 0 ? Math.min(1, doneCount / countable) : 0;
				if (status === "skipped") skippedBy = units.find((x) => x.status === "skipped")!.skippedBy;
				if (!reached)
					needs =
						chapterNeeds ??
						`Finish the chapter's ${countable - doneCount} open unit${countable - doneCount === 1 ? "" : "s"}`;
			} else {
				const p = unitProgressOf(u, e, u.lessonsToComplete ?? 0);
				const missing = (u.requires ?? []).filter((r) => !doneSet.has(r));
				if (p.done) status = "done";
				else if (skippedChapter) {
					status = "skipped";
					skippedBy = "placement";
				} else if (testedOut && countsTowardChapter(u)) {
					status = "skipped";
					skippedBy = "exam";
				} else if (!open) status = "locked";
				else if (missing.length) status = "locked";
				else status = lessons > 0 ? "started" : "open";
				progress = p.progress;
				if (status === "locked")
					needs = chapterNeeds ?? `After ${missing.map((m) => curriculumUnit(m)?.title ?? m).join(" and ")}`;
			}
			if (status === "done" || status === "skipped") {
				doneSet.add(id);
				if (countsTowardChapter(u)) doneCount++;
			}
			const slovakTerm = u.slovakTerm ?? (isUnitId(id) ? unitInfo(id as UnitId)?.slovakTerm : undefined);
			const grammarTerm = u.grammarTerm ?? (isUnitId(id) ? unitInfo(id as UnitId)?.grammarTerm : undefined);
			units.push({
				id,
				kind: u.kind,
				title: u.title,
				tagline: u.tagline,
				glyph: u.glyph,
				status,
				...(skippedBy ? { skippedBy } : {}),
				lessons,
				reps: e?.reps ?? 0,
				accuracy,
				progress,
				...(slovakTerm ? { slovakTerm } : {}),
				...(grammarTerm ? { grammarTerm } : {}),
				...(u.scene ? { scene: u.scene } : {}),
				...(needs ? { needs } : {}),
			});
		}
		const chapterDone = doneCount >= countable;
		const cleared = gate
			? skippedChapter || testedOut || isGateFinished.has(ch.id) || (open && chapterDone && !hasExam(ch.id))
			: chapterDone || skippedChapter;
		if (inTarget) {
			total += countable;
			done += doneCount;
		}
		if (open && !cleared && !current) current = ch.id;
		chapters.push({
			id: ch.id,
			stage: ch.stage,
			title: ch.title,
			tagline: ch.tagline,
			open,
			done: chapterDone,
			cleared,
			...(chapterNeeds ? { needs: chapterNeeds } : {}),
			doneCount,
			total: countable,
			units,
		});
		opensNext = open && (gate ? cleared : countable - doneCount <= CHAPTER_SLACK);
		previous = chapters.at(-1);
	}
	const cur = chapters.find((c) => c.id === (current ?? chapters[chapters.length - 1]!.id))!;
	const level = STAGES.find((s) => s.id === cur.stage)!.level;
	const levelChapters = chapters.filter((c) => c.stage === cur.stage);
	const lv = levelChapters.reduce((n, c) => n + c.doneCount, 0);
	const lt = levelChapters.reduce((n, c) => n + c.total, 0);
	return { chapters, current: cur.id, level, levelProgress: lt ? lv / lt : 0, done, total };
}

export function seedGate(
	evidence: Record<string, UnitEvidence | undefined>,
	opts: { startChapter?: string } = {},
): ChapterGate {
	const isRequired = (id: string) => countsTowardChapter(curriculumUnit(id)!) && !id.startsWith("pairs-");
	const state = curriculumState(evidence, "B2", opts);
	const gate: ChapterGate = { opened: [], finished: [] };
	let open = true;
	for (const ch of state.chapters) {
		const left = ch.units.filter(
			(u) => isRequired(u.id) && u.status !== "done" && u.status !== "skipped" && !isDone(u, evidence),
		).length;
		if (open || ch.open) {
			gate.opened.push(ch.id);
			if (left === 0) gate.finished.push(ch.id);
		}
		open = (open || ch.open) && left <= CHAPTER_SLACK;
	}
	return gate;
}

function isDone(u: UnitState, evidence: Record<string, UnitEvidence | undefined>): boolean {
	const unit = curriculumUnit(u.id)!;
	return unitProgressOf(unit, evidence[u.id], unit.lessonsToComplete ?? 0).done;
}

export function nextLessonUnit(state: CurriculumState): UnitId {
	const isForm = (u: UnitState) => !u.id.startsWith("pairs-");
	const pick = (
		kinds: CurriculumKind[],
		statuses: UnitStatus[],
		chapters = state.chapters,
		fits: (u: UnitState) => boolean = () => true,
	) => {
		for (const ch of chapters) {
			if (!ch.open) continue;
			const u = ch.units.find((x) => kinds.includes(x.kind) && statuses.includes(x.status) && fits(x));
			if (u) return u.id as UnitId;
		}
		return undefined;
	};
	const current = state.chapters.filter((ch) => ch.id === state.current);
	const next =
		pick(["drill"], ["started", "open"], current, isForm) ??
		pick(["words"], ["started", "open"], current) ??
		pick(["drill"], ["started", "open"], current) ??
		pick(["drill"], ["started", "open"]) ??
		pick(["words"], ["started", "open"]) ??
		[...state.chapters.flatMap((c) => c.units)]
			.filter((u) => (u.kind === "drill" || u.kind === "words") && u.status === "done")
			.sort((a, b) => (a.accuracy ?? 1) - (b.accuracy ?? 1))[0]?.id;
	return (next ?? "words") as UnitId;
}

export interface Projection {
	target: Cefr;
	hoursDone: number;
	hoursTarget: number;
	plannedWeekly: number;
	paceMinutes: number;
	paceDays: number;
	etaPlanned: string | null;
	etaPace: string | null;
}

export const MIN_PACE_DAYS = 7;
export const PACE_WINDOW_DAYS = 14;

export function paceEta(hoursLeft: number, paceMinutes: number, paceDays: number, now: Date): string | null {
	if (paceDays < MIN_PACE_DAYS || paceMinutes <= 0) return null;
	return addDaysIso(now, hoursLeft / (paceMinutes / 60));
}

function addDaysIso(from: Date, days: number): string {
	const d = new Date(from.getTime() + Math.round(days) * 86_400_000);
	return d.toISOString().slice(0, 10);
}

export function hoursDone(state: CurriculumState): number {
	let hours = 0;
	let prev = 0;
	for (const s of STAGES) {
		const span = GUIDED_HOURS[s.level] - prev;
		prev = GUIDED_HOURS[s.level];
		const chapters = state.chapters.filter((c) => c.stage === s.id);
		const done = chapters.reduce((n, c) => n + c.doneCount, 0);
		const total = chapters.reduce((n, c) => n + c.total, 0);
		if (total > 0) hours += span * (done / total);
	}
	return hours;
}

const DAYS_PER_WEEK = 6;

export function projection(
	state: CurriculumState,
	opts: { target: Cefr; minutesPerDay: number; daysPerWeek?: number; recentMinutes: number[]; now: Date },
): Projection {
	const done = hoursDone(state);
	const targetHours = GUIDED_HOURS[opts.target];
	const left = Math.max(0, targetHours - done);
	const plannedWeekly = (opts.minutesPerDay / 60) * (opts.daysPerWeek ?? DAYS_PER_WEEK);
	const paceMinutes = opts.recentMinutes.length
		? opts.recentMinutes.reduce((a, b) => a + b, 0) / opts.recentMinutes.length
		: 0;
	const etaPlanned = plannedWeekly > 0 ? addDaysIso(opts.now, (left / plannedWeekly) * 7) : null;
	const paceDays = opts.recentMinutes.filter((m) => m > 0).length;
	const etaPace = opts.recentMinutes.length >= 14 ? paceEta(left, paceMinutes, paceDays, opts.now) : null;
	return {
		target: opts.target,
		hoursDone: Math.round(done),
		hoursTarget: targetHours,
		plannedWeekly: Math.round(plannedWeekly * 10) / 10,
		paceMinutes: Math.round(paceMinutes),
		paceDays,
		etaPlanned,
		etaPace,
	};
}

export type TaskKind =
	| "review"
	| "listen"
	| "lesson"
	| "strengthen"
	| "words"
	| "read"
	| "watch"
	| "speak"
	| "write"
	| "fluency"
	| "exam"
	| "blitz";

export interface PlanTask {
	id: TaskKind;
	reason?: string;
	title: string;
	line: string;
	minutes: number;
	done: boolean;
	unit?: string;
	via?: "tutor" | "speak";
	href?: string;
	from?: string;
}

export interface DailyPlan {
	minutes: number;
	tasks: PlanTask[];
	done: number;
	total: number;
}

interface DayEvidence {
	units: Record<string, number>;
	reviews: number;
	blitz: number;
	mixups?: number;
	personal?: number;
	talks: number;
	stories: number;
	tutors: number;
	reads?: number;
	listens?: number;
	watches?: number;
	speaks?: number;
	rereads?: number;
	fasts?: number;
	writings?: number;
	sounds?: number;
}

export interface PlanExam {
	chapter: string;
	title: string;
	done: boolean;
	passed?: boolean;
	opens?: string;
}

interface PlanInput {
	steps?: readonly ArcStepState[];
	exam?: PlanExam;
	state: CurriculumState;
	evidence: Record<string, UnitEvidence | undefined>;
	day: DayEvidence;
	review: { due: number; newLeft: number; available: boolean };
	minutesPerDay: number;
	next: UnitId;
	lessonUnit?: UnitId;
	dayOfYear: number;
	priorDays?: readonly StrandDay[];
	scenes?: string[];
	weak?: UnitId[];
	mixups?: Array<[string, string]>;
	worse?: UnitId[];
	personal?: { focus: string };
	watch?: {
		id: string;
		title: string;
		minutes: number;
		coverage?: number;
		estimated?: boolean;
		captionLang?: string;
		chosen?: boolean;
	};
	reread?: boolean;
	story?: string;
	carried?: Array<{ id: string; from: string }>;
	solo?: boolean;
}

const BUDGET_ORDER: Record<TaskKind, number> = {
	review: 0,
	exam: 0.5,
	lesson: 1,
	listen: 2,
	speak: 3,
	write: 3.5,
	read: 4,
	watch: 4,
	fluency: 5,
	strengthen: 6,
	blitz: 6,
	words: 7,
};

const TASK_MINUTES = {
	listen: LISTEN_MINUTES,
	lesson: 3,
	strengthen: 3,
	words: 3,
	read: 4,
	speak: 6,
	write: 5,
	fluency: 3,
	blitz: 1,
	exam: 4,
} as const;

export function dailyPlan(input: PlanInput): DailyPlan {
	const { state, evidence, day, review } = input;
	const all = state.chapters.flatMap((c) => c.units);
	const byId = new Map(all.map((u) => [u.id, u]));
	const lessonsBeforeToday = (id: string) => (evidence[id]?.lessons ?? 0) - (day.units[id] ?? 0);
	const tasks: PlanTask[] = [];

	const budget = Math.max(5, Math.round(input.minutesPerDay));
	if (review.available && (review.due > 0 || day.reviews > 0 || review.newLeft > 0)) {
		const available = day.reviews + review.due + review.newLeft;
		const minutes = Math.max(2, Math.min(10, Math.floor(budget / 3), Math.ceil(available / 4)));
		const limit = Math.min(available, minutes * 4);
		const remaining = Math.max(0, limit - day.reviews);
		const done = remaining === 0 || (!review.due && !review.newLeft);
		const due = Math.min(review.due, remaining);
		tasks.push({
			id: "review",
			title: "Review",
			line: done
				? "Review complete"
				: due > 0
					? (due === review.due ? String(due) : due + " of " + review.due) +
						" due " +
						(review.due === 1 ? "card" : "cards") +
						" — try each from memory"
					: remaining + " new " + (remaining === 1 ? "word" : "words") + " waiting",
			minutes,
			done,
			href: "/review?limit=" + limit,
		});
	}

	const brief = budget < 9;
	tasks.push({
		id: "listen",
		title: "Listen",
		line:
			(day.listens ?? 0) > 0
				? "Listening complete"
				: (brief ? "Five" : "Ten") + " sentences you can follow — hear each, then type what you heard",
		minutes: brief ? 2 : TASK_MINUTES.listen,
		done: (day.listens ?? 0) > 0,
		href: brief ? "/listen?count=5" : "/listen",
	});

	const steps = input.steps ?? [];
	const stepReason = (id: ArcStepId | undefined) => {
		const index = steps.findIndex((step) => step.id === id && step.status !== "done");
		const title = state.chapters.find((c) => c.id === state.current)?.title;
		return index < 0 ? undefined : `Step ${index + 1} of ${steps.length} in “${title}”`;
	};
	const stepWith = (unit: string) => steps.find((step) => step.units.some((u) => u.id === unit))?.id;
	const withReason = (id: ArcStepId | undefined) => {
		const reason = stepReason(id);
		return reason ? { reason } : {};
	};

	if (input.exam) {
		const { chapter, title, done, passed, opens } = input.exam;
		tasks.push({
			id: "exam",
			title: `Exam: ${title}`,
			line: done
				? passed
					? "Passed today"
					: "Tried today. Take it again when you are ready"
				: `Ten mixed questions from the chapter. 8 right ${opens ? `opens “${opens}”` : "finishes the path"}`,
			minutes: TASK_MINUTES.exam,
			done,
			href: `/exam?chapter=${chapter}`,
			...(done ? {} : withReason("exam")),
		});
	}

	const activeNext = input.lessonUnit && (day.units[input.lessonUnit] ?? 0) > 0 ? input.lessonUnit : input.next;
	const next = byId.get(activeNext);
	const nextUnitInfo = isUnitId(activeNext) ? unitInfo(activeNext) : undefined;
	const slovakLabel = next?.slovakTerm ?? nextUnitInfo?.slovakTerm;
	const grammarLabel = next?.grammarTerm ?? nextUnitInfo?.grammarTerm;
	const isWords = next?.kind === "words" || nextUnitInfo?.kind === "words";
	const prefix = isWords ? "Words" : "Grammar";
	const termSuffix = slovakLabel ? ` · ${slovakLabel}` : "";
	const lineGrammar = grammarLabel ? `${grammarLabel} — ` : "";
	const newGroundDone = (day.units[activeNext] ?? 0) > 0;
	const nextClean = next ? bareUnitTitle(next.title) : "";
	const isLessonDue = !input.exam || input.exam.done || newGroundDone;
	if (isLessonDue)
		tasks.push({
			id: "lesson",
			title: next ? `${prefix}: ${nextClean}${termSuffix}` : "Grammar lesson",
			line: next
				? next.lessons > 0
					? `Lesson ${next.lessons + 1} · ${lineGrammar}${next.tagline}`
					: `New · ${lineGrammar}${next.tagline}`
				: "The next step on your path",
			minutes: TASK_MINUTES.lesson,
			done: newGroundDone,
			unit: activeNext,
			href: `/lesson?unit=${activeNext}`,
			...(newGroundDone ? {} : withReason(stepWith(activeNext))),
		});

	const spot = (input.weak ?? [])
		.map((id) => byId.get(id))
		.find((u) => u && (u.kind === "drill" || u.kind === "words") && u.id !== activeNext && u.status !== "locked");
	const worseUnit = spot
		? undefined
		: (input.worse ?? [])
				.map((id) => byId.get(id))
				.find((u) => u && (u.kind === "drill" || u.kind === "words") && u.id !== activeNext && u.status !== "locked");
	const weak =
		spot ??
		worseUnit ??
		all
			.filter(
				(u) => u.kind === "drill" && u.id !== activeNext && lessonsBeforeToday(u.id) >= 1 && (u.accuracy ?? 1) < 0.85,
			)
			.sort((a, b) => (a.accuracy ?? 1) - (b.accuracy ?? 1))[0];
	const strengthenDone =
		Object.keys(day.units).some(
			(id) => id !== activeNext && (lessonsBeforeToday(id) >= 1 || id === spot?.id) && (day.units[id] ?? 0) > 0,
		) ||
		day.blitz > 0 ||
		(day.mixups ?? 0) > 0 ||
		(day.personal ?? 0) > 0;
	const mixups = input.mixups ?? [];
	if (!spot && input.personal) {
		tasks.push({
			id: "strengthen",
			title: `Strengthen: Your plan · ${input.personal.focus}`,
			line: "Built from your own mistakes — the words, pairs and units your guide picked",
			minutes: TASK_MINUTES.strengthen,
			done: strengthenDone,
			href: "/lesson?mode=personal",
		});
	} else if (!spot && mixups.length > 0) {
		tasks.push({
			id: "strengthen",
			title: `Strengthen: Mix-ups · ${mixups[0]!.join(" / ")}`,
			line: `${mixups.length === 1 ? "A pair of words you mix up" : `${mixups.length} pairs of words you mix up`} — typed, both sides in turn, plus the look-alikes they predict`,
			minutes: TASK_MINUTES.strengthen,
			done: strengthenDone,
			href: "/lesson?mode=mixups",
		});
	} else if (weak) {
		const weakInfo = isUnitId(weak.id) ? unitInfo(weak.id) : undefined;
		const weakSlovak = weak.slovakTerm ?? weakInfo?.slovakTerm;
		const weakClean = bareUnitTitle(weak.title);
		tasks.push({
			id: "strengthen",
			title: `Strengthen: ${weakClean}${weakSlovak ? ` · ${weakSlovak}` : ""}`,
			line: spot
				? `A weak spot on record — a typed lesson, mixed with related units`
				: worseUnit
					? `Slipping lately: ${Math.round((worseUnit.accuracy ?? 0) * 100)}% right — a typed lesson, mixed with related units`
					: `${Math.round((weak.accuracy ?? 0) * 100)}% right so far — a typed lesson, mixed with related units`,
			minutes: TASK_MINUTES.strengthen,
			done: strengthenDone,
			unit: weak.id,
			href: `/lesson?unit=${weak.id}`,
		});
	} else if (all.some((u) => u.kind === "drill" && lessonsBeforeToday(u.id) >= 1 && u.id !== "words")) {
		tasks.push({
			id: "blitz",
			title: "Blitz",
			line: "60 seconds across everything you have started",
			minutes: TASK_MINUTES.blitz,
			done: strengthenDone,
			href: "/lesson?mode=blitz",
		});
	}

	const wordsUnit = all.find(
		(u) =>
			u.kind === "words" && u.id !== activeNext && u.id !== spot?.id && (u.status === "open" || u.status === "started"),
	);
	if (wordsUnit) {
		const wordsDone = Object.keys(day.units).some(
			(id) => byId.get(id)?.kind === "words" && id !== activeNext && id !== spot?.id && (day.units[id] ?? 0) > 0,
		);
		const wordsInfo = isUnitId(wordsUnit.id) ? unitInfo(wordsUnit.id) : undefined;
		const wordsSlovak = wordsUnit.slovakTerm ?? wordsInfo?.slovakTerm;
		const wordsClean = bareUnitTitle(wordsUnit.title);
		tasks.push({
			id: "words",
			title: `Words: ${wordsClean}${wordsSlovak ? ` · ${wordsSlovak}` : ""}`,
			line: wordsUnit.tagline,
			minutes: TASK_MINUTES.words,
			done: wordsDone,
			unit: wordsUnit.id,
			href: `/lesson?unit=${wordsUnit.id}`,
			...(wordsDone ? {} : withReason(stepWith(wordsUnit.id))),
		});
	}

	const readDone = (day.reads ?? 0) > 0;
	tasks.push({
		id: "read",
		title: input.story ? `Read: ${input.story}` : "Read",
		line: input.story
			? readDone
				? "Read today"
				: "Tap any word for its meaning"
			: readDone
				? "Read today's part of the story"
				: "Read the next part of the story — tap any word for its meaning",
		minutes: TASK_MINUTES.read,
		done: readDone,
		href: "/read",
	});

	if (input.watch) {
		tasks.push({
			id: "watch",
			title: `Watch: ${input.watch.title}`,
			line:
				(day.watches ?? 0) > 0
					? "Watched today"
					: input.watch.coverage === undefined
						? `${input.watch.captionLang ?? "Other-language"} captions — listen first, then reveal`
						: `${input.watch.estimated ? "About " : ""}${Math.round(input.watch.coverage * 100)} of every 100 words known — listen first, then reveal`,
			minutes: input.watch.minutes,
			done: (day.watches ?? 0) > 0,
			href: `/watch?id=${input.watch.id}`,
		});
	}

	const current = state.chapters.find((c) => c.id === state.current);
	const tutorUnit = current?.units.find((u) => u.kind === "tutor" && (u.status === "open" || u.status === "started"));
	const chapterScene = current?.units.find((u) => u.kind === "goal")?.scene;
	const scenes = [...new Set([chapterScene, ...(input.scenes ?? [])].filter((s): s is string => !!s))];
	const scene = scenes.length ? scenes[input.dayOfYear % scenes.length] : undefined;
	const speakDone = (day.speaks ?? 0) + (tutorUnit ? day.tutors : 0) > 0;
	const spokeLast = !!input.priorDays?.findLast((d) => d.speaks || d.writings)?.speaks;
	const writeToday = (day.writings ?? 0) > 0 || (spokeLast && budget >= 9 && !speakDone);
	if (writeToday)
		tasks.push({
			id: "write",
			title: "Write",
			line: "A few sentences of your own — Lanna reads them after you finish and asks about the spots to look at",
			minutes: TASK_MINUTES.write,
			done: (day.writings ?? 0) > 0,
			href: "/write",
		});
	const writeTakesOutputSlot = writeToday && !tutorUnit && !speakDone;
	if (!writeTakesOutputSlot) {
		if (input.solo || budget < 9) {
			tasks.push({
				id: "speak",
				title: "Speak",
				line: "One minute out loud — describe a familiar topic in your own words",
				minutes: 2,
				done: speakDone,
				href: "/speak/self-talk",
			});
		} else if (tutorUnit) {
			const tutorClean = bareUnitTitle(tutorUnit.title);
			tasks.push({
				id: "speak",
				title: `With the tutor: ${tutorClean}`,
				line: `${tutorUnit.tagline} · ${tutorUnit.lessons}/${TUTOR_SESSIONS} sessions`,
				minutes: TASK_MINUTES.speak,
				done: speakDone,
				unit: tutorUnit.id,
				via: "tutor",
				href: "/curriculum?view=chapters#unit-" + encodeURIComponent(tutorUnit.id),
			});
		} else if (scene) {
			tasks.push({
				id: "speak",
				title: "Speak",
				line:
					scene === chapterScene
						? "Say the chapter's scene out loud — the tutor answers and asks you to fix your slips"
						: "Say a scene from your goals out loud — the tutor answers and asks you to fix your slips",
				minutes: TASK_MINUTES.speak,
				done: speakDone,
				unit: scene,
				via: "speak",
				href: `/speak/tutor?scene=${scene}`,
				...(scene === chapterScene && !speakDone ? withReason("scene") : {}),
			});
		} else {
			tasks.push({
				id: "speak",
				title: "Speak",
				line: "A scene out loud — the tutor answers and asks you to fix your slips",
				minutes: TASK_MINUTES.speak,
				done: speakDone,
				via: "speak",
				href: "/speak/tutor",
			});
		}
	}

	const soundUnit = current?.units.find((u) => u.kind === "sound" && (u.status === "open" || u.status === "started"));
	const fluencyDone = (day.rereads ?? 0) + (day.fasts ?? 0) + (day.sounds ?? 0) > 0;
	const rereadDay = input.reread && input.dayOfYear % 2 === 1;
	tasks.push(
		soundUnit && !fluencyDone
			? {
					id: "fluency",
					title: `Sound: ${bareUnitTitle(soundUnit.title)}`,
					line: "Hear two words that differ by one sound, then say the lines after the voice",
					minutes: TASK_MINUTES.fluency,
					done: false,
					unit: soundUnit.id,
					href: `/sound?id=${encodeURIComponent(soundUnit.id)}`,
					...withReason("sound"),
				}
			: rereadDay
				? {
						id: "fluency",
						title: "Read it faster",
						line: "An episode you have read, against the clock — words a minute, then one question",
						minutes: TASK_MINUTES.fluency,
						done: fluencyDone,
						href: "/speed?mode=reread",
					}
				: {
						id: "fluency",
						title: "Speed",
						line: "Six sentences you know, each said three times in a shrinking window",
						minutes: TASK_MINUTES.fluency,
						done: fluencyDone,
						href: "/speed?mode=fast",
					},
	);

	const prior = input.priorDays ?? [];
	const reviewMinutes = tasks.find((t) => t.id === "review")?.minutes ?? 0;
	const focus = practiceFocus(tasks, prior, input.dayOfYear, budget - reviewMinutes, input.story);
	const order =
		readingFirst(prior, input.dayOfYear) && input.story
			? { ...BUDGET_ORDER, read: BUDGET_ORDER.listen, listen: BUDGET_ORDER.read }
			: BUDGET_ORDER;
	const rank = (task: PlanTask) => {
		if (task.done) return -4;
		if (task.id === "review") return -3;
		if (task.id === "exam") return -2;
		if (task.id === "watch" && input.watch?.chosen) return -2;
		if (task.id === focus?.id) return -1;
		return order[task.id];
	};
	const keep = new Set<TaskKind>();
	let remaining = budget;
	for (const task of [...tasks].sort((x, y) => rank(x) - rank(y))) {
		if (task.minutes > remaining) continue;
		keep.add(task.id);
		remaining -= task.minutes;
	}
	const carried = new Map((input.carried ?? []).map((item) => [item.id, item.from]));
	const selected = tasks.filter((task) => keep.has(task.id));
	const priority = (task: PlanTask) =>
		task.id === "exam" && !task.done
			? -1
			: task.id === focus?.id
				? 0
				: carried.has(task.id) && !task.done
					? 1
					: task.id === "review"
						? 2
						: 3;
	const ordered = selected
		.sort((x, y) => priority(x) - priority(y))
		.map((task) => {
			const from = carried.get(task.id);
			const item = task.id === focus?.id ? focus : task;
			return from && !task.done ? { ...item, from } : item;
		});
	return {
		minutes: budget - remaining,
		tasks: ordered,
		done: ordered.filter((t) => t.done).length,
		total: ordered.length,
	};
}

export function tutorUnitPrompt(unit: CurriculumUnit): string {
	const cleanTitle = bareUnitTitle(unit.title);
	return `Lesson with the tutor: ${cleanTitle}. ${unit.brief ?? unit.tagline}`;
}
