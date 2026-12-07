/**
 * Estonian rules a program can check for certain (2026-12-07).
 *
 * The same contract as the Slovak checker (core/slovak-check.ts): each rule
 * has one right answer, so a hit is evidence the tutor can quote, and no hit
 * proves nothing. Every word list is closed and a rule fires only on the
 * forms it names; tests run every shipped Estonian story sentence and the
 * Tatoeba examples through it.
 *
 *   one script per word        no Cyrillic look-alike letter inside a Latin word
 *   ei tule, ei ole            the verb after ei has no personal ending
 *   ma ei osta raamatut        a negated object is partitive; mul ei ole autot
 *   tahan minna, pean minema   da-infinitive after tahtma, võima, oskama; ma-infinitive after hakkama, pidama
 *   mulle meeldib              the one who likes is in the allative
 *   ma elan, nad elavad        the verb ending agrees with the pronoun
 *   ma olen                    olema agrees too: mina olen, not mina on
 *   elan Tallinnas, lähen kooli  a place you are in is inessive, a place you go to illative
 *   laua peal, minu juures     a postposition takes the genitive
 *   ootan sind                 a pronoun object of these verbs is partitive
 */

export interface EstonianIssue {
	rule:
		| "mixed-script"
		| "negation-verb-form"
		| "negation-partitive"
		| "infinitive-choice"
		| "meeldima-allative"
		| "verb-agreement"
		| "olema-person"
		| "location-case"
		| "postposition-genitive"
		| "partitive-pronoun";
	/** The text as written. */
	found: string;
	/** What standard Estonian writes instead, when there is one answer. */
	fix?: string;
	/** One plain sentence for the tutor. */
	why: string;
}

export interface EstonianCheck {
	verified: boolean;
	issues: EstonianIssue[];
}

const WORD = /[\p{L}\p{M}]+/gu;
const VOWEL = /[aeiouõäöüy]$/u;

function bare(word: string): string {
	return word.normalize("NFC").toLocaleLowerCase("et");
}

function capitalized(word: string, like: string): string {
	const first = like[0]!;
	return first !== first.toLocaleLowerCase("et") ? word[0]!.toLocaleUpperCase("et") + word.slice(1) : word;
}

const CYRILLIC_TO_LATIN: Record<string, string> = {
	а: "a",
	е: "e",
	о: "o",
	р: "p",
	с: "c",
	х: "x",
	у: "y",
	і: "i",
	А: "A",
	В: "B",
	Е: "E",
	К: "K",
	М: "M",
	Н: "H",
	О: "O",
	Р: "P",
	С: "C",
	Т: "T",
	Х: "X",
};

// ─── Pronouns ───────────────────────────────────────────────────────────────

type Person = "1sg" | "2sg" | "3sg" | "1pl" | "2pl" | "3pl";
const PRONOUN_PERSON: Record<string, Person> = {
	ma: "1sg",
	mina: "1sg",
	sa: "2sg",
	sina: "2sg",
	me: "1pl",
	meie: "1pl",
	te: "2pl",
	teie: "2pl",
	nad: "3pl",
	nemad: "3pl",
};
const PERSON_ENDING: Record<Person, string> = {
	"1sg": "n",
	"2sg": "d",
	"3sg": "b",
	"1pl": "me",
	"2pl": "te",
	"3pl": "vad",
};
const OLEMA: Record<Person, string> = {
	"1sg": "olen",
	"2sg": "oled",
	"3sg": "on",
	"1pl": "oleme",
	"2pl": "olete",
	"3pl": "on",
};
const ALLATIVE: Record<string, string> = {
	ma: "mulle",
	mina: "minule",
	sa: "sulle",
	sina: "sinule",
	me: "meile",
	meie: "meile",
	te: "teile",
	teie: "teile",
};
const PARTITIVE_PRONOUN: Record<string, string> = {
	ma: "mind",
	mina: "mind",
	sa: "sind",
	sina: "sind",
	nad: "neid",
	nemad: "neid",
};
const GENITIVE_PRONOUN: Record<string, string> = {
	ma: "minu",
	mina: "minu",
	sa: "sinu",
	sina: "sinu",
	nad: "nende",
	nemad: "nende",
};
const HABITIVE = new Set(["mul", "sul", "tal", "meil", "teil", "neil", "minul", "sinul", "temal"]);

// ─── Nouns: nominative, genitive and partitive singular ─────────────────────

const NOUN_FORMS: [nominative: string, genitive: string, partitive: string][] = [
	["raamat", "raamatu", "raamatut"],
	["auto", "auto", "autot"],
	["kohv", "kohvi", "kohvi"],
	["tee", "tee", "teed"],
	["leib", "leiva", "leiba"],
	["vesi", "vee", "vett"],
	["sõber", "sõbra", "sõpra"],
	["uks", "ukse", "ust"],
	["aken", "akna", "akent"],
	["laps", "lapse", "last"],
	["mees", "mehe", "meest"],
	["naine", "naise", "naist"],
	["laud", "laua", "lauda"],
	["kool", "kooli", "kooli"],
	["pood", "poe", "poodi"],
	["jaam", "jaama", "jaama"],
	["park", "pargi", "parki"],
	["linn", "linna", "linna"],
	["vend", "venna", "venda"],
	["õde", "õe", "õde"],
	["aed", "aia", "aeda"],
	["mägi", "mäe", "mäge"],
	["meri", "mere", "merd"],
	["tool", "tooli", "tooli"],
	["kass", "kassi", "kassi"],
	["koer", "koera", "koera"],
	["õun", "õuna", "õuna"],
	["piim", "piima", "piima"],
	["kirjutuslaud", "kirjutuslaua", "kirjutuslauda"],
	["telefon", "telefoni", "telefoni"],
	["korter", "korteri", "korterit"],
	["arvuti", "arvuti", "arvutit"],
	["pilet", "pileti", "piletit"],
	["võti", "võtme", "võtit"],
	["raha", "raha", "raha"],
	["aega", "aja", "aega"],
	["aeg", "aja", "aega"],
	["töö", "töö", "tööd"],
	["maja", "maja", "maja"],
	["tuba", "toa", "tuba"],
	["kirik", "kiriku", "kirikut"],
	["Tallinn", "Tallinna", "Tallinna"],
	["Tartu", "Tartu", "Tartut"],
];
/** A nominative or genitive that is never also the partitive, mapped to the partitive. */
const NOT_PARTITIVE = new Map<string, { partitive: string; genitiveOnly: boolean }>();
/** A nominative that is never also the genitive, mapped to the genitive. */
const NOMINATIVE_TO_GENITIVE = new Map<string, string>();
for (const [nominative, genitive, partitive] of NOUN_FORMS) {
	const nom = bare(nominative);
	const gen = bare(genitive);
	const part = bare(partitive);
	if (nom !== part) NOT_PARTITIVE.set(nom, { partitive: part, genitiveOnly: false });
	if (gen !== part && gen !== nom) NOT_PARTITIVE.set(gen, { partitive: part, genitiveOnly: true });
	if (nom !== gen) NOMINATIVE_TO_GENITIVE.set(nom, gen);
}
NOT_PARTITIVE.delete("aega");

const POSTPOSITIONS = new Set([
	"peal",
	"peale",
	"pealt",
	"all",
	"alla",
	"alt",
	"kõrval",
	"kõrvale",
	"kõrvalt",
	"juures",
	"juurde",
	"juurest",
	"taga",
	"tagant",
	"ees",
	"ette",
	"eest",
	"lähedal",
	"lähedale",
	"sees",
	"jaoks",
	"kohta",
	"vastas",
	"ümber",
	"pärast",
]);
const PRONOUN_POSTPOSITIONS = new Set([
	"juures",
	"juurde",
	"juurest",
	"jaoks",
	"kohta",
	"kõrval",
	"kõrvale",
	"taga",
	"ees",
]);

// ─── Verbs ──────────────────────────────────────────────────────────────────

const MA_TO_DA: Record<string, string> = {
	minema: "minna",
	tulema: "tulla",
	olema: "olla",
	sööma: "süüa",
	jooma: "juua",
	tegema: "teha",
	nägema: "näha",
	lugema: "lugeda",
	õppima: "õppida",
	elama: "elada",
	rääkima: "rääkida",
	kirjutama: "kirjutada",
	ujuma: "ujuda",
	ostma: "osta",
	vaatama: "vaadata",
	aitama: "aidata",
	saama: "saada",
	sõitma: "sõita",
	ootama: "oodata",
	võtma: "võtta",
	andma: "anda",
	hakkama: "hakata",
	mõtlema: "mõelda",
	magama: "magada",
	mängima: "mängida",
	laulma: "laulda",
	tantsima: "tantsida",
	kuulama: "kuulata",
	töötama: "töötada",
	jooksma: "joosta",
	istuma: "istuda",
	käima: "käia",
	jääma: "jääda",
	tooma: "tuua",
	viima: "viia",
	müüma: "müüa",
	maksma: "maksta",
	panema: "panna",
	küsima: "küsida",
	vastama: "vastata",
	puhkama: "puhata",
	helistama: "helistada",
	külastama: "külastada",
	kohtuma: "kohtuda",
	alustama: "alustada",
	lõpetama: "lõpetada",
	avama: "avada",
	leidma: "leida",
	tundma: "tunda",
	teadma: "teada",
	ütlema: "öelda",
	kuulma: "kuulda",
	seisma: "seista",
	kõndima: "kõndida",
	õpetama: "õpetada",
	armastama: "armastada",
};
const DA_TO_MA: Record<string, string> = {};
for (const [ma, da] of Object.entries(MA_TO_DA)) DA_TO_MA[da] = ma;
DA_TO_MA["mõtelda"] = "mõtlema";

function forms(stems: string[], endings: string[]): Set<string> {
	return new Set(stems.flatMap((stem) => endings.map((ending) => stem + ending)));
}
const PRESENT = ["n", "d", "b", "me", "te", "vad"];

const DA_GOVERNORS = new Set([
	...forms(["taha", "või", "oska", "armasta", "proovi", "kavatse", "julge", "püüa"], PRESENT),
	...forms(["saa"], PRESENT),
	"tahtsin",
	"tahtsid",
	"tahtis",
	"tahtsime",
	"tahtsite",
	"võisin",
	"võis",
	"oskasin",
	"oskas",
	"sain",
	"sai",
	"meeldib",
	"meeldis",
	"tahaksin",
	"tahaks",
	"võiksin",
	"võiks",
	"armastasin",
]);
const SAAMA_FORMS = new Set([
	...forms(["saa"], PRESENT),
	"sain",
	"said",
	"sai",
	"saime",
	"saite",
	"saadi",
	"saaks",
	"saaksin",
]);
const SAAMA_IDIOMS = new Set(["olema", "minema", "hakkama"]);
const MA_GOVERNORS = new Set([
	...forms(["hakka", "pea"], PRESENT),
	"hakkasin",
	"hakkas",
	"hakkasime",
	"pidin",
	"pidi",
	"pidime",
	"pidite",
	"pidid",
	"peaksin",
	"peaks",
]);
/** Verbs a ma-infinitive can depend on inside a da-infinitive phrase: tahan magama minna. */
const MOTION_AFTER_MA = new Set([
	"minna",
	"minema",
	"lähen",
	"läheb",
	"läks",
	"tulla",
	"tulema",
	"jääda",
	"jääma",
	"jään",
	"hakata",
	"hakkama",
	"panna",
	"saata",
]);
const TEGEMA_FORMS = new Set(["tegema", "teha", "teen", "teeb", "tegin", "tegi", "teeme"]);

const INTRANSITIVE_STEMS = new Set([
	"ole",
	"lähe",
	"tule",
	"sõida",
	"ela",
	"käi",
	"jää",
	"istu",
	"seisa",
	"maga",
	"kõnni",
	"jookse",
	"lenda",
	"uju",
	"tööta",
	"puhka",
	"oska",
	"saa",
	"pea",
	"taha",
	"või",
	"hakka",
	"ela",
]);

const NOT_CONNEGATIVE_D = new Set([
	"nad",
	"need",
	"neid",
	"mind",
	"sind",
	"meid",
	"teid",
	"kõiki",
	"mingid",
	"sellised",
	"kuid",
	"nüüd",
	"vaid",
	"aed",
	"sead",
	"head",
]);
const NOT_CONNEGATIVE_N = new Set(["siin"]);
const PARTICIPLE = /(nud|tud|dud)$/u;
const PAST_PERSONAL = /(sin|sime|site|in)$/u;

const LOCATIVE_VERBS = forms(["ela", "tööta"], [...PRESENT, "sin", "sid", "s", "sime", "site"]);
const OLEMA_FORMS = new Set(["olen", "oled", "on", "oleme", "olete", "olin", "olid", "oli", "olime", "olite"]);
const MOTION_VERBS = new Set([
	"lähen",
	"lähed",
	"läheb",
	"läheme",
	"lähete",
	"lähevad",
	"lähme",
	"läksin",
	"läksid",
	"läks",
	"läksime",
	"läksite",
	"minna",
	"minema",
	"tulen",
	"tuled",
	"tuleb",
	"tuleme",
	"tulete",
	"tulevad",
	"tulin",
	"tulid",
	"tuli",
	"tulime",
	"tulla",
	"tulema",
]);
const NOT_INESSIVE = new Set([
	"siis",
	"kas",
	"ees",
	"taas",
	"alles",
	"eks",
	"täis",
	"juures",
	"väljas",
	"kus",
	"mis",
	"kes",
	"miks",
	"uus",
	"kaunis",
	"valmis",
	"poiss",
	"mees",
	"kaasas",
	"üles",
	"ülesse",
	"ikkagis",
	"kuidas",
	"seetõttu",
	"vahest",
	"järgmis",
	"rõõmus",
]);

const PARTITIVE_OBJECT_STEMS = [
	"aita",
	"armasta",
	"oota",
	"otsi",
	"vaata",
	"kuula",
	"karda",
	"igatse",
	"usalda",
	"sega",
];
const PARTITIVE_OBJECT_VERBS = new Map<string, Person | "imperative">();
for (const stem of [...PARTITIVE_OBJECT_STEMS, "täna"]) {
	if (stem !== "täna") PARTITIVE_OBJECT_VERBS.set(stem, "imperative");
	for (const [ending, person] of [
		["n", "1sg"],
		["d", "2sg"],
		["b", "3sg"],
		["me", "1pl"],
		["te", "2pl"],
		["vad", "3pl"],
		["sin", "1sg"],
		["s", "3sg"],
		["sime", "1pl"],
		["site", "2pl"],
	] as const)
		PARTITIVE_OBJECT_VERBS.set(stem + ending, person);
}
/** Words after an object that show the clause goes on without a new subject. */
const AFTER_OBJECT = new Set([
	"täna",
	"homme",
	"eile",
	"enam",
	"praegu",
	"siin",
	"seal",
	"kunagi",
	"ka",
	"veel",
	"ja",
	"sest",
	"aga",
	"väga",
	"kogu",
	"iga",
	"nüüd",
	"kohe",
	"hommikul",
	"õhtul",
]);

export function checkEstonian(text: string): EstonianCheck {
	const clean = text.normalize("NFC");
	const matches = [...clean.matchAll(WORD)];
	const words = matches.map((m) => m[0]);
	const lower = words.map(bare);
	const gapAfter = matches.map((m, i) =>
		clean.slice(m.index + m[0].length, i + 1 < matches.length ? matches[i + 1]!.index : clean.length),
	);
	const gapBefore = (i: number) => (i === 0 ? clean.slice(0, matches[0]!.index) : gapAfter[i - 1]!);
	const joined = (i: number) => /^\s+$/u.test(gapAfter[i] ?? "");
	const clauseEndsAfter = (i: number) => i === words.length - 1 || /[.!?;:,–—)]/u.test(gapAfter[i]!);
	const opensClause = (i: number) => i === 0 || /[.!?;:,–—(«"„]\s*$/u.test(gapBefore(i));
	const objectEndsAt = (i: number) =>
		clauseEndsAfter(i) || (joined(i) && i + 1 < words.length && AFTER_OBJECT.has(lower[i + 1]!));
	const issues: EstonianIssue[] = [];
	const pair = (i: number) => `${words[i]} ${words[i + 1]}`;

	for (const word of words) {
		const hasLatin = /\p{Script=Latin}/u.test(word);
		const hasCyrillic = /\p{Script=Cyrillic}/u.test(word);
		if (!hasLatin || !hasCyrillic) continue;
		const mapped = [...word].map((ch) => (/\p{Script=Cyrillic}/u.test(ch) ? (CYRILLIC_TO_LATIN[ch] ?? null) : ch));
		issues.push({
			rule: "mixed-script",
			found: word,
			fix: mapped.includes(null) ? undefined : mapped.join(""),
			why: "This word mixes Cyrillic letters into Latin; it looks right but no dictionary or search will find it.",
		});
	}

	for (let i = 0; i < words.length - 1; i++) {
		if (!joined(i)) continue;
		const a = lower[i]!;
		const b = lower[i + 1]!;
		const next = lower[i + 2];

		if (a === "ei" || (a === "ära" && opensClause(i))) {
			const verb = words[i + 1]!;
			if (a === "ei" && b === "on") {
				issues.push({
					rule: "negation-verb-form",
					found: pair(i),
					fix: `${words[i]} ole`,
					why: "After ei the verb takes its negative form, which for olema is ole (ei ole, or pole).",
				});
			} else if (verb === b && !PARTICIPLE.test(b) && b !== "ole") {
				const ending = ["vad", "me", "te", "b", "n", "d"].find((e) => b.endsWith(e) && b.length > e.length + 2);
				const stem = ending ? b.slice(0, -ending.length) : "";
				const excluded =
					(ending === "d" && (NOT_CONNEGATIVE_D.has(b) || b.endsWith("id"))) ||
					(ending === "n" && NOT_CONNEGATIVE_N.has(b)) ||
					(a === "ära" && ending !== "d");
				if (ending && VOWEL.test(stem) && !excluded) {
					const past = PAST_PERSONAL.test(b);
					issues.push({
						rule: "negation-verb-form",
						found: pair(i),
						fix: past ? undefined : `${words[i]} ${stem}`,
						why:
							a === "ära"
								? "ära is followed by the bare stem with no personal ending (ära tule, ära karda)."
								: past
									? "After ei the verb has no personal ending: the bare stem for now (ei tule), the -nud form for the past (ei tulnud)."
									: "After ei the verb has no personal ending: one form for every person (ma ei tule, nad ei tule).",
					});
				}
			}
		}

		if (a === "ei" && i > 0 && joined(i - 1) && next !== undefined && joined(i + 1)) {
			const subject = lower[i - 1]!;
			const object = NOT_PARTITIVE.get(next);
			const transitive = !INTRANSITIVE_STEMS.has(b) && b !== "on";
			if ((PRONOUN_PERSON[subject] || subject === "ta" || subject === "tema") && transitive && object) {
				const noun = words[i + 2]!;
				const ends = object.genitiveOnly ? clauseEndsAfter(i + 2) : objectEndsAt(i + 2);
				if (ends && !(next !== undefined && i + 3 < words.length && POSTPOSITIONS.has(lower[i + 3]!))) {
					issues.push({
						rule: "negation-partitive",
						found: `${words[i]} ${words[i + 1]} ${noun}`,
						fix: `${words[i]} ${words[i + 1]} ${capitalized(object.partitive, noun)}`,
						why: "Under negation the object is always partitive (ma ei osta raamatut), never the nominative or genitive.",
					});
				}
			}
		}
		if (HABITIVE.has(a) && ((b === "ei" && next === "ole") || b === "pole")) {
			const at = b === "pole" ? i + 2 : i + 3;
			const noun = words[at];
			const object = noun ? NOT_PARTITIVE.get(lower[at]!) : undefined;
			if (noun && object && !object.genitiveOnly && joined(at - 1) && objectEndsAt(at)) {
				issues.push({
					rule: "negation-partitive",
					found: words.slice(i, at + 1).join(" "),
					fix: [...words.slice(i, at), capitalized(object.partitive, noun)].join(" "),
					why: "Saying you do not have something takes the partitive (mul ei ole autot, mul pole aega).",
				});
			}
		}

		const motionFollows = next !== undefined && joined(i + 1) && MOTION_AFTER_MA.has(next);
		const saamaIdiom = SAAMA_FORMS.has(a) && SAAMA_IDIOMS.has(b);
		if (DA_GOVERNORS.has(a) && MA_TO_DA[b] && !motionFollows && !saamaIdiom) {
			const da = b === "minema" && next !== undefined && DA_TO_MA[next] ? null : MA_TO_DA[b]!;
			if (da)
				issues.push({
					rule: "infinitive-choice",
					found: pair(i),
					fix: `${words[i]} ${capitalized(da, words[i + 1]!)}`,
					why: `"${a}" takes the da-infinitive (tahan minna, võin tulla, meeldib lugeda), not the ma-infinitive.`,
				});
		}
		const tegemaFollows = next !== undefined && TEGEMA_FORMS.has(next);
		if (MA_GOVERNORS.has(a) && DA_TO_MA[b] && !tegemaFollows) {
			issues.push({
				rule: "infinitive-choice",
				found: pair(i),
				fix: `${words[i]} ${capitalized(DA_TO_MA[b]!, words[i + 1]!)}`,
				why: `"${a}" takes the ma-infinitive (hakkan õppima, pean minema), not the da-infinitive.`,
			});
		}

		const person = PRONOUN_PERSON[a];
		if (person && (b === "meeldib" || b === "meeldis") && ALLATIVE[a]) {
			issues.push({
				rule: "meeldima-allative",
				found: pair(i),
				fix: `${capitalized(ALLATIVE[a]!, words[i]!)} ${words[i + 1]}`,
				why: "With meeldima the one who likes is in the allative (mulle meeldib, sulle meeldib); the thing liked is the subject.",
			});
		} else if (person && person !== "3pl" && b === "on") {
			issues.push({
				rule: "olema-person",
				found: pair(i),
				fix: `${words[i]} ${OLEMA[person]}`,
				why: `olema agrees with its subject: ${a} ${OLEMA[person]}. "On" is only for ta and nad (and "mul on" for having).`,
			});
		} else if (person && b !== "meeldib" && b !== "meeldis") {
			const ending = b.endsWith("vad") ? "vad" : b.endsWith("b") ? "b" : null;
			const wanted = PERSON_ENDING[person];
			if (ending && ending !== wanted && b.length > ending.length + 2 && VOWEL.test(b.slice(0, -ending.length))) {
				issues.push({
					rule: "verb-agreement",
					found: pair(i),
					fix: `${words[i]} ${b.slice(0, -ending.length)}${wanted}`,
					why: `After "${a}" the verb ends in -${wanted} (ma elan, sa elad, me elame, te elate, nad elavad).`,
				});
			}
		}

		const staticHere = LOCATIVE_VERBS.has(a) || (OLEMA_FORMS.has(a) && clauseEndsAfter(i + 1));
		if (staticHere && b.endsWith("sse") && b !== "sisse" && b.length > 4) {
			const participleNext = next !== undefined && PARTICIPLE.test(next);
			if (!participleNext)
				issues.push({
					rule: "location-case",
					found: pair(i),
					fix: `${words[i]} ${capitalized(`${b.slice(0, -3)}s`, words[i + 1]!)}`,
					why: "Where you are is inessive -s (elan Tallinnas); -sse says where you go to.",
				});
		}
		if (MOTION_VERBS.has(a) && clauseEndsAfter(i + 1)) {
			if (b === "kodus") {
				issues.push({
					rule: "location-case",
					found: pair(i),
					fix: `${words[i]} koju`,
					why: "Going home is koju; kodus means at home.",
				});
			} else if (b.length >= 5 && /[aeiouõäöü]s$/u.test(b) && !b.endsWith("ses") && !NOT_INESSIVE.has(b)) {
				issues.push({
					rule: "location-case",
					found: pair(i),
					fix: `${words[i]} ${capitalized(`${b}se`, words[i + 1]!)}`,
					why: "Where you go to is illative -sse (lähen Tallinnasse); -s says where you already are.",
				});
			}
		}

		const genitive = NOMINATIVE_TO_GENITIVE.get(a);
		if (genitive && POSTPOSITIONS.has(b)) {
			issues.push({
				rule: "postposition-genitive",
				found: pair(i),
				fix: `${capitalized(genitive, words[i]!)} ${words[i + 1]}`,
				why: `A postposition such as "${b}" takes the genitive: ${genitive} ${b}.`,
			});
		}
		if (GENITIVE_PRONOUN[a] && PRONOUN_POSTPOSITIONS.has(b)) {
			issues.push({
				rule: "postposition-genitive",
				found: pair(i),
				fix: `${capitalized(GENITIVE_PRONOUN[a]!, words[i]!)} ${words[i + 1]}`,
				why: `A postposition takes the genitive: ${GENITIVE_PRONOUN[a]} ${b} (minu juures, sinu jaoks).`,
			});
		}

		const verbPerson = PARTITIVE_OBJECT_VERBS.get(a);
		const objectPerson = PRONOUN_PERSON[b];
		if (verbPerson && objectPerson && PARTITIVE_PRONOUN[b] && objectEndsAt(i + 1)) {
			const samePerson = verbPerson === objectPerson || (verbPerson === "imperative" && objectPerson === "2sg");
			if (!samePerson)
				issues.push({
					rule: "partitive-pronoun",
					found: pair(i),
					fix: `${words[i]} ${PARTITIVE_PRONOUN[b]}`,
					why: `"${a}" takes its object in the partitive: ${PARTITIVE_PRONOUN[b]} (ootan sind, aita mind).`,
				});
		}
	}

	return { verified: false, issues };
}
