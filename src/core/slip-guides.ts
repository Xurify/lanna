import type { CaseIssue } from "./case-check.ts";
import type { LanguageId } from "./language.ts";

export interface SlipGuide {
	focus: string;
	question: string;
	rule: string;
	unit?: string;
}

const SLOVAK: Record<string, SlipGuide> = {
	"vocalized-preposition": {
		focus: "Short prepositions: s/so, z/zo, k/ku, v/vo",
		question: "Say the two words out loud, one right after the other. Is the preposition easy to hear?",
		rule: "A one-letter preposition gets a vowel before a word that starts with the same or a similar sound: s and z before s, z, š, ž; k before k, g; v before v, f. Before mňa, mne and mnou the vowel is always written.",
	},
	"preposition-case": {
		focus: "The pronoun ja after a preposition",
		question: "Which case does this preposition take, and what is ja in that case?",
		rule: "After a preposition ja is mňa in the genitive and the accusative, mne in the dative and the locative, and mnou in the instrumental.",
	},
	"nie-je": {
		focus: "Not is: two words",
		question: "How many words is this?",
		rule: "The verb byť is negated with a separate word, nie. Other verbs take ne- joined to the front.",
	},
	"czech-letter": {
		focus: "Letters that are not Slovak",
		question: "Is every letter in this word in the Slovak alphabet?",
		rule: "Slovak has no ř, ě or ů. Those letters are Czech, and so is the word that needs them.",
	},
	"budem-perfective": {
		focus: "The future of perfective verbs",
		question: "Is this verb about doing something for a while, or about getting it done once?",
		rule: "Budem, budeš, bude… goes only with an imperfective infinitive. The present form of a perfective verb already means the future, so it needs no budem.",
		unit: "motion",
	},
	"budem-ist": {
		focus: "The future of ísť",
		question: "Does ísť make its future the way other verbs do?",
		rule: "The future of ísť is one word built with the prefix pô-, never budem with the infinitive.",
		unit: "motion",
	},
	bohemism: {
		focus: "Czech expressions",
		question: "Would you hear this in Slovak, or in Czech?",
		rule: "Slovak says “it is about” with the verb ísť and the preposition o, not with jednať sa.",
	},
	"numeral-gender": {
		focus: "Two: dva, dve, dvaja",
		question: "What gender is the word you are counting?",
		rule: "Dve counts feminine and neuter words. Dva counts masculine things and animals. Dvaja counts masculine people.",
		unit: "numbers",
	},
	"clitic-order": {
		focus: "The second place in the clause",
		question: "Which small words have no stress of their own here, and where do they stand in a Slovak clause?",
		rule: "The small unstressed words stand second in the clause, after the first stressed word or phrase, in this order: som, si, sme, ste; then sa or si; then mi, ti, mu; then ma, ťa, ho.",
		unit: "clitics",
	},
	"experiencer-case": {
		focus: "Verbs that put the person in the accusative",
		question: "Who feels it here, and which case does this verb put that person in?",
		rule: "With baví, bolí, zaujíma and similar verbs the person is in the accusative, not in the dative.",
	},
	"plural-only-numeral": {
		focus: "Counting words that have no singular",
		question: "Does this word have a singular at all?",
		rule: "Words with no singular are counted with jedny, dvoje and troje, and from four with štvoro and the genitive plural.",
		unit: "numbers",
	},
	"past-agreement": {
		focus: "The plural in the past tense",
		question: "How many people did it?",
		rule: "The past form agrees with the subject. With sme and ste it is plural and ends in -li.",
		unit: "past",
	},
	"hrdina-instrumental": {
		focus: "Masculine people in -a, instrumental",
		question: "This word ends in -a. Is it feminine?",
		rule: "Masculine people in -a, such as hrdina and kolega, end in -om in the instrumental singular. The ending -ou is for feminine words.",
		unit: "ins",
	},
	"soft-caron-before-ei": {
		focus: "d, t, n, l before e and i",
		question: "Which letter comes right after the one with the soft mark?",
		rule: "Before e, i and í Slovak writes plain d, t, n and l. The soft sound is already heard there, so the mark is not written.",
	},
};

const RUSSIAN: Record<string, SlipGuide> = {
	"mixed-script": {
		focus: "Latin letters inside a Russian word",
		question: "Are all the letters in this word Cyrillic?",
		rule: "Some Latin letters look like Cyrillic ones. A word that mixes them reads right, but no dictionary finds it.",
	},
	"hushing-spelling": {
		focus: "Spelling after ж, ш, ч, щ",
		question: "Which letter comes right before the vowel?",
		rule: "After ж, ш, ч and щ Russian writes и, never ы. After ч and щ it writes а and у, never я and ю.",
	},
	"velar-spelling": {
		focus: "Spelling after г, к, х",
		question: "Which letter comes right before the vowel?",
		rule: "After г, к and х Russian writes и, never ы.",
	},
	"reflexive-ending": {
		focus: "The endings -ся and -сь",
		question: "Does the part before the reflexive ending finish in a vowel or in a consonant?",
		rule: "After a consonant the reflexive ending is -ся. After a vowel it is -сь.",
	},
	"tsya-tsa": {
		focus: "The endings -тся and -ться",
		question: "Which question does the verb answer: что делать? or что делает?",
		rule: "The infinitive, что делать?, is written -ться. The third person, что делает?, is written -тся.",
	},
	"vocalized-preposition": {
		focus: "Short prepositions: в/во, с/со, к/ко, о/об",
		question: "Say the two words out loud. Is the preposition easy to say before this sound?",
		rule: "Some prepositions change before hard-to-say beginnings: в, с and к add о before certain consonant groups and before forms of я, and о becomes об before а, э, и, о, у.",
	},
	"pronoun-case": {
		focus: "Pronouns after a preposition",
		question: "Which case does this preposition take?",
		rule: "A preposition decides the case of the pronoun after it: у, от, до, без and для take the genitive, к takes the dative, с meaning “with” takes the instrumental.",
	},
	"n-pronoun": {
		focus: "н- after a preposition",
		question: "What happens to он, она and они right after a preposition?",
		rule: "After a preposition the forms of он, она, оно and они start with н-. Without it the word means his, her or their.",
	},
	"location-case": {
		focus: "Where or where to after в",
		question: "Does the sentence say where something is, or where it is going?",
		rule: "For где?, where, в takes the prepositional. For куда?, where to, it takes the accusative.",
		unit: "where-or-where-to",
	},
	"na-place": {
		focus: "Places that take на",
		question: "Is this one of the places that go with на?",
		rule: "Some places take на, not в: улица, остановка, вокзал, работа, почта and a few more. There is no rule for which; learn them as a list.",
		unit: "prepositional-place",
	},
	"k-dative": {
		focus: "The dative after к",
		question: "Which case does к take?",
		rule: "The preposition к takes the dative. Words in -а and -я end in -е there, and words in -ия end in -ии.",
		unit: "dative-singular",
	},
	"preposition-case": {
		focus: "The case after a preposition",
		question: "Which case does this preposition take?",
		rule: "у, от, до, из, без and для take the genitive. к takes the dative. с meaning “with” takes the instrumental.",
	},
	"animate-accusative": {
		focus: "People and animals as the object",
		question: "Who does the action here, and who receives it?",
		rule: "The object is in the accusative. For a masculine person or animal it looks like the genitive. A word in -а or -я ends in -у or -ю.",
		unit: "accusative-singular",
	},
	"gender-agreement": {
		focus: "Agreement with the noun",
		question: "What gender is the noun?",
		rule: "The word before a noun takes the noun's gender. Words for men in -а, such as папа, are masculine.",
		unit: "possessives",
	},
	"budu-perfective": {
		focus: "The future of perfective verbs",
		question: "Is this verb about doing something for a while, or about getting it done once?",
		rule: "Буду goes only with an imperfective infinitive. The present form of a perfective verb already means the future.",
		unit: "future",
	},
	"phase-perfective": {
		focus: "Verbs after начать, продолжать, кончить",
		question: "Can you begin or stop something that is seen as already complete?",
		rule: "After verbs of beginning, continuing and stopping the infinitive is imperfective.",
	},
	chtoby: {
		focus: "чтобы",
		question: "What comes after a verb of wanting or asking, and in which form is the verb?",
		rule: "“So that” is one word, чтобы. When it has its own subject, its verb is in the past tense form.",
	},
	"ne-separate": {
		focus: "не with a verb",
		question: "Is не part of the verb?",
		rule: "Не is written apart from a verb.",
	},
	"potomu-chto": {
		focus: "потому что",
		question: "How many words is “because” in Russian?",
		rule: "“Because” is two words in Russian, with no hyphen.",
	},
};

const ESTONIAN: Record<string, SlipGuide> = {
	"mixed-script": {
		focus: "Cyrillic letters inside an Estonian word",
		question: "Are all the letters in this word Latin?",
		rule: "Some Cyrillic letters look like Latin ones. A word that mixes them reads right, but no dictionary finds it.",
	},
	"negation-verb-form": {
		focus: "The verb after ei and ära",
		question: "Does the verb keep its personal ending after ei?",
		rule: "After ei and ära the verb loses its personal ending and stays the same for every person.",
		unit: "negation",
	},
	"negation-partitive": {
		focus: "The object under negation",
		question: "The sentence says no. Which case does the object take then?",
		rule: "In a negative sentence the object is always in the partitive.",
		unit: "partitive-object",
	},
	"infinitive-choice": {
		focus: "The ma- and da-infinitive",
		question: "Which infinitive does the first verb ask for?",
		rule: "Wanting, being able and liking take the da-infinitive. Beginning, having to and going to do something take the ma-infinitive.",
		unit: "ma-or-da",
	},
	"meeldima-allative": {
		focus: "The person with meeldima",
		question: "Who likes it, and which case does meeldima put that person in?",
		rule: "With meeldima the person who likes something is in the allative, the ending -le.",
		unit: "allative-singular",
	},
	"verb-agreement": {
		focus: "The verb ending for each person",
		question: "Who does it, and which ending goes with that person?",
		rule: "The endings are -n for ma, -d for sa, -b for ta, -me for me, -te for te and -vad for nad.",
		unit: "present-singular",
	},
	"olema-person": {
		focus: "olema for each person",
		question: "Who is it about, and which form of olema goes with that person?",
		rule: "Olema changes with its subject. On is only for ta and nad, and for having something.",
		unit: "present-singular",
	},
	"location-case": {
		focus: "Where or where to",
		question: "Does the sentence say where something is, or where it is going?",
		rule: "Where something is takes the inessive, -s. Where it goes takes the illative, -sse or a short form.",
		unit: "inner-cases",
	},
	"postposition-genitive": {
		focus: "The case before a postposition",
		question: "Which case stands before this small word?",
		rule: "The word before a postposition is in the genitive.",
		unit: "genitive-singular",
	},
	"partitive-pronoun": {
		focus: "Pronouns in the partitive",
		question: "Which case does this verb ask for?",
		rule: "Verbs such as ootama, aitama and armastama always take their object in the partitive.",
		unit: "pronoun-cases",
	},
};

const GUIDES: Partial<Record<LanguageId, Record<string, SlipGuide>>> = {
	slovak: SLOVAK,
	russian: RUSSIAN,
	estonian: ESTONIAN,
};

export function guideForRule(language: string, rule: string): SlipGuide | undefined {
	return GUIDES[language as LanguageId]?.[rule];
}

const SLOVAK_CASE_UNITS: Record<string, string> = {
	genitive: "gen",
	dative: "dat",
	accusative: "acc-fem",
	locative: "loc",
	instrumental: "ins",
};
const RUSSIAN_CASE_UNITS: Record<string, string> = {
	genitive: "genitive-singular",
	dative: "dative-singular",
	accusative: "accusative-singular",
	prepositional: "prepositional-place",
	instrumental: "instrumental-singular",
};

const PLACE_THEN_MOVEMENT =
	"takes the instrumental for where something is, and the accusative for movement to that spot";
const RUSSIAN_IN_OR_ON =
	"takes the prepositional for where something is, and the accusative for movement to that place";
const SLOVAK_IN = "takes the locative for where something is and for months, and the accusative for days of the week";
const RUSSIAN_WITH_OR_FROM = "takes the instrumental when it means “with”, and the genitive when it means “from”";

const TWO_CASE_PREPOSITIONS: Readonly<Record<string, string>> = {
	v: SLOVAK_IN,
	vo: SLOVAK_IN,
	na: "takes the locative for where something is, and the accusative for movement to that place",
	o: "meaning “about” takes the locative; with some verbs, such as zaujímať sa o, it takes the accusative",
	po: "takes the locative or the accusative, never the dictionary form of a feminine word",
	nad: PLACE_THEN_MOVEMENT,
	pod: PLACE_THEN_MOVEMENT,
	pred: PLACE_THEN_MOVEMENT,
	medzi: PLACE_THEN_MOVEMENT,
	za: PLACE_THEN_MOVEMENT,
	в: RUSSIAN_IN_OR_ON,
	во: RUSSIAN_IN_OR_ON,
	на: RUSSIAN_IN_OR_ON,
	о: "meaning “about” takes the prepositional",
	об: "meaning “about” takes the prepositional",
	с: RUSSIAN_WITH_OR_FROM,
	со: RUSSIAN_WITH_OR_FROM,
	под: PLACE_THEN_MOVEMENT,
	за: PLACE_THEN_MOVEMENT,
	между: "takes the instrumental",
};

const PLACE_OR_MOVEMENT = new Set(["na", "nad", "pod", "pred", "medzi", "za", "в", "во", "на", "под", "за"]);

export function guideForCase(language: string, issue: CaseIssue): SlipGuide {
	const trigger = issue.trigger.toLowerCase();
	if (issue.rule === "verb-person")
		return {
			focus: "The verb ending for each person",
			question: `Who does it here? Does the ending of ${issue.word} fit ${trigger}?`,
			rule: "In the present tense the ending says who does it: -m for ja, -š for ty, -me for my, -te for vy.",
			unit: "present",
		};
	const units = language === "russian" ? RUSSIAN_CASE_UNITS : SLOVAK_CASE_UNITS;
	if (issue.rule === "object-case")
		return {
			focus: "The object in the accusative",
			question: `${issue.trigger} acts on something. Which case does that word take?`,
			rule:
				language === "russian"
					? "The object of the verb is in the accusative. Feminine words in -а and -я change to -у and -ю. Masculine people and animals take the genitive form."
					: "The object of the verb is in the accusative. Feminine words in -a change to -u. Masculine people and animals take the genitive form in the singular.",
			unit: units.accusative,
		};
	const placeOrMovement = PLACE_OR_MOVEMENT.has(trigger);
	const unit = trigger === "na" ? "kam-kde" : units[issue.wants[0] ?? ""];
	return {
		focus: `The case after “${trigger}”`,
		question: placeOrMovement
			? `Does the sentence say where something is, or where it is going? Which case does “${trigger}” take for that?`
			: `Which case does “${trigger}” take here?`,
		rule: `“${trigger}” ${TWO_CASE_PREPOSITIONS[trigger] ?? `takes the ${issue.wants[0]}`}.`,
		...(unit ? { unit } : {}),
	};
}
