/**
 * Slovak rules a program can check for certain (2026-11-01).
 *
 * The accuracy eval (docs/research/slovak-accuracy-eval.md) found models
 * accepting "s sestrou" with the rule in their context, and rejecting
 * curated, correct sentences. So the rules that need no judgment are checked
 * here, and their hits are handed to the tutor as evidence:
 *
 *   s/z/k/v → so/zo/ku/vo   before a word starting with the same sound group
 *   bezo mňa, predo mnou    -o before mňa, mnou, mne (also so mnou, ku mne)
 *   bezo mňa, so mnou       the case of "ja" after a one-case preposition
 *   Baví ma, not *Baví mi   the verbs of interest and feeling take the accusative
 *   dvoje dvere             plural-only nouns count with dvoje, troje, štvoro
 *   nie je                  never "nieje"
 *   no Czech letters        ř, ě, ů, or bohemism "jedná sa o"
 *   budem + perfective      a short list of common perfective infinitives, and "budem ísť"
 *   dva / dve / dvaja       against the noun's gender, when the dictionary
 *                           gives that form one gender only
 *   clitic order            sa/si before a short dative (páči sa mi),
 *                           som/si/sme/ste second after a pronoun (ja som čítal),
 *                           and no clause-initial past auxiliary (Som ho videl)
 *
 * A sentence equal to a curated dictionary example is `verified`. No hit
 * proves nothing: most mistakes need a person or a model. Pure; the
 * dictionary comes in through `lookup`.
 */

interface SlovakIssue {
	rule:
		| "vocalized-preposition"
		| "preposition-case"
		| "nie-je"
		| "czech-letter"
		| "budem-perfective"
		| "budem-ist"
		| "bohemism"
		| "numeral-gender"
		| "clitic-order"
		| "experiencer-case"
		| "plural-only-numeral"
		| "past-agreement"
		| "hrdina-instrumental"
		| "soft-caron-before-ei";
	/** The text as written. */
	found: string;
	/** What standard Slovak writes instead, when there is one answer. */
	fix?: string;
	/** One plain sentence for the tutor. */
	why: string;
}

interface SlovakCheck {
	/** The whole text is a curated dictionary example. */
	verified: boolean;
	issues: SlovakIssue[];
}

export interface SlovakLookup {
	/** Genders the dictionary gives this lowercased form ("feminine",
	 *  "neuter", "masculine-animate", "masculine-inanimate"); empty when it is
	 *  not a noun form it knows. */
	genders(form: string): string[];
	/** The text is a curated example sentence. */
	isVerifiedExample(text: string): boolean;
	hrdinaInstrumentalFix?(form: string): string | null;
}

/** Vocalized prepositions: the bare form before a word that starts with these letters. */
const VOCALIZE: Record<string, { before: RegExp; full: string; letters: string }> = {
	s: { before: /^[szšž]/i, full: "so", letters: "s, z, š or ž" },
	z: { before: /^[szšž]/i, full: "zo", letters: "s, z, š or ž" },
	k: { before: /^[kg]/i, full: "ku", letters: "k or g" },
	v: { before: /^[vf]/i, full: "vo", letters: "v or f" },
};

/** Prepositions that take -o before the pronoun "ja" in mňa, mnou, mne
 *  (Pravidlá slovenského pravopisu; "bezo mňa", "predo mnou"). */
const VOCALIZE_BEFORE_ME: Record<string, string> = {
	s: "so",
	z: "zo",
	k: "ku",
	v: "vo",
	bez: "bezo",
	beze: "bezo",
	ode: "odo",
	prede: "predo",
	od: "odo",
	nad: "nado",
	pod: "podo",
	pred: "predo",
	cez: "cezo",
};
const ME = new Set(["mňa", "mnou", "mne"]);

/** Prepositions with one case only, and the form of "ja" in it, already vocalized. */
const ME_IN_CASE: Record<string, { form: string; caseName: string; full: string }> = {
	bez: { form: "mňa", caseName: "genitive", full: "bezo" },
	bezo: { form: "mňa", caseName: "genitive", full: "bezo" },
	od: { form: "mňa", caseName: "genitive", full: "odo" },
	odo: { form: "mňa", caseName: "genitive", full: "odo" },
	do: { form: "mňa", caseName: "genitive", full: "do" },
	u: { form: "mňa", caseName: "genitive", full: "u" },
	okrem: { form: "mňa", caseName: "genitive", full: "okrem" },
	z: { form: "mňa", caseName: "genitive", full: "zo" },
	zo: { form: "mňa", caseName: "genitive", full: "zo" },
	pre: { form: "mňa", caseName: "accusative", full: "pre" },
	cez: { form: "mňa", caseName: "accusative", full: "cezo" },
	cezo: { form: "mňa", caseName: "accusative", full: "cezo" },
	k: { form: "mne", caseName: "dative", full: "ku" },
	ku: { form: "mne", caseName: "dative", full: "ku" },
	s: { form: "mnou", caseName: "instrumental", full: "so" },
	so: { form: "mnou", caseName: "instrumental", full: "so" },
};

/** Third-person forms of baviť, zaujímať, mrzieť, nudiť, tešiť, hnevať, with
 *  the thing as subject: the person is accusative (ma, ťa), never mi, ti. */
const EXPERIENCER = new Set(
	[
		"baví bavia bavilo bavil bavila bavili",
		"zaujíma zaujímajú zaujímalo zaujímal zaujímala zaujímali",
		"mrzí mrzia mrzelo",
		"nudí nudia nudilo nudil nudila nudili",
		"teší tešia tešilo",
		"hnevá hnevajú hnevalo",
	]
		.join(" ")
		.split(" ")
		.flatMap((w) => [w, `ne${w}`]),
);
const ACCUSATIVE_OF: Record<string, string> = { mi: "ma", ti: "ťa" };
const ACCUSATIVE_CLITICS = new Set(["ma", "ťa", "ho", "ju", "nás", "vás", "ich"]);

/** Plural-only nouns ("hodinky" is left out: it is also the plural of "hodinka"). */
const PLURAL_ONLY = new Set(["dvere", "nohavice", "okuliare", "nožnice", "rifle", "džínsy"]);
const COLLECTIVE: Record<string, string> = { dva: "dvoje", dve: "dvoje", tri: "troje", štyri: "štvoro" };

/** Every form but "bude": with it the infinitive can be the subject ("Najlepšie
 *  bude zavolať mu.") or hang on modal "dať sa" ("Bude sa to dať opraviť?"),
 *  and both are right. */
const BUDEM = new Set(["budem", "budeš", "budeme", "budete", "budú"]);

/** Common perfective infinitives (each one checked against KSSJ "dok."). */
const PERFECTIVE = new Set([
	"urobiť",
	"spraviť",
	"napísať",
	"prečítať",
	"kúpiť",
	"predať",
	"povedať",
	"prísť",
	"odísť",
	"dať",
	"vziať",
	"zobrať",
	"zavolať",
	"pomôcť",
	"zjesť",
	"vypiť",
	"nájsť",
	"otvoriť",
	"zatvoriť",
	"začať",
	"skončiť",
	"stretnúť",
	"poslať",
	"pozrieť",
	"uvariť",
	"zaplatiť",
	"vrátiť",
	"zistiť",
	"zabudnúť",
	"naučiť",
	"darovať",
	"prežiť",
	"zmestiť",
]);

const CLITICS = new Set(["sa", "si", "to", "ho", "mu", "mi", "ti", "ju", "ich", "ma", "ťa", "nám", "vám", "im", "jej"]);

/** mi, ti, mu have no stressed use; nám, jej, im can open a sentence ("Nám sa to páči."). */
const DATIVE_BEFORE_REFLEXIVE = /(?<!\p{L})(mi|ti|mu)\s+(sa)(?!\p{L})|(?<!\p{L})(mi|mu)\s+(si)(?!\p{L})/giu;

/** Ja, ty, my or vy opens the clause, so the auxiliary stands second, before the past form. */
const AUXILIARY_AFTER_PAST = /(?<!\p{L})(ja|ty|my|vy)\s+(\p{L}{2,}l[aoi]?)\s+(som|si|sme|ste)(?!\p{L})/giu;

/** "sme" is always "we", so a past form beside it ends in -li. Nouns ending in -l (hotel, festival) are skipped through the dictionary. */
const SINGULAR_PAST_WITH_SME =
	/(?<!\p{L})(?:(\p{L}*[aeiouy]l[ao]?)( +)(sme)|(sme)( +)(\p{L}*[aeiouy]l[ao]?))(?!\p{L})/giu;

const PREPOSITIONS = new Set([
	"na",
	"do",
	"v",
	"vo",
	"za",
	"pre",
	"cez",
	"o",
	"po",
	"pri",
	"pod",
	"nad",
	"pred",
	"k",
	"ku",
	"s",
	"so",
	"z",
	"zo",
	"od",
	"u",
	"bez",
]);

/** čítal → čítali, robila → robili, bol → boli; -ol and -iel forms drop the vowel (mohol → mohli, išiel → išli), so they get no fix. */
function pluralPast(past: string): string | null {
	const stem = past.replace(/[ao]$/u, (end, at) => (past[at - 1] === "l" ? "" : end));
	if (stem.toLocaleLowerCase("sk") === "bol") return `${stem}i`;
	if (/(ol|iel)$/iu.test(stem)) return null;
	return `${stem}i`;
}

/** Past auxiliaries never open a declarative clause; "Som tu" has no l-participle and stays valid. */
const CLAUSE_INITIAL_AUX =
	/(?:(?:^|[.!?]\s+|:\s+)([Ss](?:om|i|me|te))|(?<=\s)(Som|Si|Sme|Ste))\s+((?:(?:sa|si|ho|mu|mi|ti|to|ju|ich|ma|ťa|nám|vám|im|jej)\s+)*)(\p{L}{2,}l[aoi]?)(?!\p{L})/gu;

const JEDNA_SA_O = /(?<!\p{L})(jedn(?:ať|ám|áš|á|áme|áte|ajú|al[aoi]?))\s+sa\s+o(?!\p{L})/giu;

const GENDERS = new Set(["feminine", "neuter", "masculine-animate", "masculine-inanimate"]);

const WORD = /[\p{L}]+/gu;
const SOFT_CARON_BEFORE_EI = /[ďťňľ][eií]/iu;
const SOFT_TO_PLAIN: Record<string, string> = {
	ď: "d",
	Ď: "D",
	ť: "t",
	Ť: "T",
	ň: "n",
	Ň: "N",
	ľ: "l",
	Ľ: "L",
};
const NUMERAL_EURO_COMPOUND = /(?:päť|deväť|sať)eur/iu;

function capitalized(word: string, like: string): string {
	return like[0] === like[0]!.toLocaleUpperCase("sk") ? word[0]!.toLocaleUpperCase("sk") + word.slice(1) : word;
}

export function checkSlovak(text: string, lookup?: SlovakLookup): SlovakCheck {
	const clean = text.normalize("NFC");
	const matches = [...clean.matchAll(WORD)];
	const words = matches.map((m) => m[0]);
	const lower = words.map((w) => w.toLocaleLowerCase("sk"));
	const gapAfter = matches.map((m, i) =>
		clean.slice(m.index + m[0].length, i + 1 < matches.length ? matches[i + 1]!.index : clean.length),
	);
	const joined = (i: number) => /^\s+$/u.test(gapAfter[i] ?? "");
	const opensClause = (i: number) => i === 0 || /[.!?;:,–—]/u.test(gapAfter[i - 1]!);
	const issues: SlovakIssue[] = [];

	for (let i = 0; i < words.length - 1; i++) {
		const rule = VOCALIZE[lower[i]!];
		if (rule && rule.before.test(lower[i + 1]!)) {
			issues.push({
				rule: "vocalized-preposition",
				found: `${words[i]} ${words[i + 1]}`,
				fix: `${capitalized(rule.full, words[i]!)} ${words[i + 1]}`,
				why: `Before a word starting with ${rule.letters} the preposition is written "${rule.full}".`,
			});
		}
	}

	for (let i = 0; i < words.length - 1; i++) {
		if (!joined(i) || !ME.has(lower[i + 1]!)) continue;
		const wanted = ME_IN_CASE[lower[i]!];
		const full = VOCALIZE_BEFORE_ME[lower[i]!];
		if (wanted && lower[i + 1] !== wanted.form)
			issues.push({
				rule: "preposition-case",
				found: `${words[i]} ${words[i + 1]}`,
				fix: `${capitalized(wanted.full, words[i]!)} ${wanted.form}`,
				why: `"${lower[i]}" takes the ${wanted.caseName}, and "ja" in the ${wanted.caseName} is "${wanted.form}".`,
			});
		else if (full)
			issues.push({
				rule: "vocalized-preposition",
				found: `${words[i]} ${words[i + 1]}`,
				fix: `${capitalized(full, words[i]!)} ${words[i + 1]}`,
				why: `Before "${lower[i + 1]}" the preposition is written "${full}".`,
			});
	}

	for (let i = 0; i < words.length - 1; i++) {
		const pronoun = ACCUSATIVE_OF[lower[i + 1]!] ? i + 1 : ACCUSATIVE_OF[lower[i]!] ? i : -1;
		if (pronoun < 0) continue;
		let verb = pronoun === i ? i + 1 : i;
		if (pronoun === i && lower[verb] === "to" && joined(i)) verb++;
		const first = Math.min(pronoun, verb);
		const last = Math.max(pronoun, verb);
		if (!EXPERIENCER.has(lower[verb] ?? "")) continue;
		let together = true;
		for (let k = first; k < last; k++) together &&= joined(k);
		if (!together) continue;
		const hasObject = [verb - 1, verb + 1].some((k) => k !== pronoun && ACCUSATIVE_CLITICS.has(lower[k] ?? ""));
		if (hasObject) continue;
		const accusative = ACCUSATIVE_OF[lower[pronoun]!]!;
		const span = words.slice(first, last + 1);
		const fix =
			pronoun === first && opensClause(first)
				? [capitalized(lower[verb]!, words[first]!), accusative, ...span.slice(1, -1)].join(" ")
				: span.map((w, k) => (first + k === pronoun ? capitalized(accusative, w) : w)).join(" ");
		issues.push({
			rule: "experiencer-case",
			found: span.join(" "),
			fix,
			why: `"${lower[verb]}" takes the person in the accusative: "${accusative}", as in "Baví ma to.", never "${lower[pronoun]}".`,
		});
	}

	for (let i = 0; i < words.length - 1; i++) {
		const collective = COLLECTIVE[lower[i]!];
		if (!collective || !joined(i) || !PLURAL_ONLY.has(lower[i + 1]!)) continue;
		issues.push({
			rule: "plural-only-numeral",
			found: `${words[i]} ${words[i + 1]}`,
			...(collective === "štvoro" ? {} : { fix: `${capitalized(collective, words[i]!)} ${words[i + 1]}` }),
			why: `"${lower[i + 1]}" has no singular, so it counts with "jedny, dvoje, troje", and from four "štvoro" + genitive plural ("štvoro dverí").`,
		});
	}

	for (const w of words)
		if (w.toLocaleLowerCase("sk") === "nieje")
			issues.push({ rule: "nie-je", found: w, fix: capitalized("nie je", w), why: '"nie je" is always two words.' });

	// A capitalized word after the first is a name: "Počúvam Dvořáka." is right.
	const czech = words
		.find((w, i) => (i === 0 || w[0] === w[0]!.toLocaleLowerCase("sk")) && /[řěůŘĚŮ]/u.test(w))
		?.match(/[řěůŘĚŮ]/u);
	if (czech)
		issues.push({
			rule: "czech-letter",
			found: czech[0],
			why: `"${czech[0]}" is a Czech letter; Slovak has no ř, ě or ů.`,
		});

	for (let i = 0; i < words.length; i++) {
		if (!BUDEM.has(lower[i]!)) continue;
		// The infinitive right after budem, or after its clitics: "budem musieť urobiť" is right.
		let j = i + 1;
		while (j < lower.length && CLITICS.has(lower[j]!)) j++;
		const next = lower[j] ?? "";
		if (next === "ísť") {
			issues.push({
				rule: "budem-ist",
				found: j === i + 1 ? `${words[i]} ${words[j]}` : `${words[i]} … ${words[j]}`,
				fix: lower[i] === "budem" ? capitalized("pôjdem", words[i]!) : undefined,
				why: `The future of "ísť" uses po- ("pôjdem, pôjdeš…"), not "${words[i]} ísť".`,
			});
		} else if (PERFECTIVE.has(next)) {
			issues.push({
				rule: "budem-perfective",
				found: `${words[i]} … ${next}`,
				why: `"${words[i]}" takes an imperfective infinitive; "${next}" is perfective, so its present form already means the future.`,
			});
		}
	}

	for (const m of clean.matchAll(JEDNA_SA_O)) {
		const verb = m[1]!;
		const lowerVerb = verb.toLocaleLowerCase("sk");
		const replacement = lowerVerb === "jedná" ? "ide o" : lowerVerb === "jednalo" ? "išlo o" : "ísť o";
		const fix =
			lowerVerb === "jedná" || lowerVerb === "jednalo" || lowerVerb === "jednať"
				? capitalized(replacement, verb)
				: undefined;
		issues.push({
			rule: "bohemism",
			found: m[0],
			...(fix ? { fix } : {}),
			why: '"jednať sa o" is a Czech form (bohemism); standard Slovak says "ide o" (past "išlo o").',
		});
	}

	for (const m of clean.matchAll(DATIVE_BEFORE_REFLEXIVE)) {
		const dative = m[1] ?? m[3]!;
		const reflexive = m[2] ?? m[4]!;
		const pair = `${reflexive.toLocaleLowerCase("sk")} ${dative.toLocaleLowerCase("sk")}`;
		const atClauseStart = /(^|[.!?;:,–—])\s*$/u.test(clean.slice(0, m.index));
		if (!atClauseStart) {
			issues.push({
				rule: "clitic-order",
				found: m[0],
				fix: pair,
				why: `"${reflexive}" comes before a short dative such as "${dative}": "páči sa mi", never "mi sa".`,
			});
			continue;
		}
		const after = [...clean.slice(m.index + m[0].length).matchAll(WORD)].map((w) => w[0]);
		const head = after.findIndex((w) => !CLITICS.has(w.toLocaleLowerCase("sk")));
		const moved = head < 0 ? [] : after.slice(0, head + 1);
		issues.push({
			rule: "clitic-order",
			found: [m[0], ...moved].join(" "),
			...(head < 0
				? {}
				: {
						fix: [capitalized(moved[head]!.toLocaleLowerCase("sk"), dative), pair, ...moved.slice(0, head)].join(" "),
					}),
			why: `"${reflexive}" comes before a short dative such as "${dative}": "páči sa mi", never "mi sa".`,
		});
	}

	for (const m of clean.matchAll(AUXILIARY_AFTER_PAST))
		issues.push({
			rule: "clitic-order",
			found: m[0],
			fix: `${m[1]} ${m[3]} ${m[2]}`,
			why: `"${m[3]}" stands second in its clause, right after "${m[1]}": "ja som čítal" or "čítal som", never "ja čítal som".`,
		});

	for (const m of clean.matchAll(CLAUSE_INITIAL_AUX)) {
		const aux = (m[1] ?? m[2])!;
		const clitics = m[3]!.trim();
		const part = m[4]!;
		const lowerPart = part.toLocaleLowerCase("sk");
		if (lowerPart === "nula" || (!clitics && lookup?.genders(lowerPart).length)) continue;
		const found = clitics ? `${aux} ${clitics} ${part}` : `${aux} ${part}`;
		issues.push({
			rule: "clitic-order",
			found,
			fix: `${capitalized(part, aux)} ${aux.toLocaleLowerCase("sk")}${clitics ? ` ${clitics}` : ""}`,
			why: `"${aux}" is an unstressed clitic and stands second after the first stressed constituent, never opening a statement.`,
		});
	}

	if (lookup) {
		for (const m of clean.matchAll(SINGULAR_PAST_WITH_SME)) {
			const past = m[1] ?? m[6]!;
			const before = clean
				.slice(0, m.index)
				.match(/(\p{L}+)\s*$/u)?.[1]
				?.toLocaleLowerCase("sk");
			if (lookup.genders(past.toLocaleLowerCase("sk")).length > 0 || (m[1] && before && PREPOSITIONS.has(before)))
				continue;
			const plural = pluralPast(past);
			issues.push({
				rule: "past-agreement",
				found: m[0],
				...(plural ? { fix: m[1] ? `${plural}${m[2]}${m[3]}` : `${m[4]}${m[5]}${plural}` } : {}),
				why: `With "sme" the past form is plural: "čítali sme", "boli sme", never "čítal sme".`,
			});
		}

		for (let i = 0; i < words.length; i++) {
			const num = lower[i]!;
			if (num !== "dva" && num !== "dve" && num !== "dvaja") continue;
			const noun = lower.slice(i + 1, i + 4).find((w) => lookup.genders(w).length > 0);
			if (!noun) continue;
			const genders = new Set(lookup.genders(noun));
			if (genders.size !== 1 || !GENDERS.has([...genders][0]!)) continue;
			const gender = [...genders][0]!;
			const femNeut = gender === "feminine" || gender === "neuter";
			if (femNeut && num !== "dve")
				issues.push({
					rule: "numeral-gender",
					found: `${words[i]} ${noun}`,
					fix: `${capitalized("dve", words[i]!)} ${noun}`,
					why: `"${noun}" is ${gender}, and feminine and neuter nouns take "dve".`,
				});
			else if (!femNeut && num === "dve")
				issues.push({
					rule: "numeral-gender",
					found: `${words[i]} ${noun}`,
					why: `"${noun}" is masculine: "dva" for things and animals, "dvaja" for male persons.`,
				});
		}

		if (lookup.hrdinaInstrumentalFix) {
			for (const word of words) {
				const rightForm = lookup.hrdinaInstrumentalFix(word.toLocaleLowerCase("sk"));
				if (!rightForm) continue;
				const fix = capitalized(rightForm, word);
				issues.push({
					rule: "hrdina-instrumental",
					found: word,
					fix,
					why: `"${word}" is a masculine animate noun of the "hrdina" type, whose instrumental singular ends in -om ("${fix}"), never -ou.`,
				});
			}
		}
	}

	const orthographyText = clean.replace(/\[[^\]]*\]/gu, " ");
	for (const match of orthographyText.matchAll(WORD)) {
		const word = match[0];
		if (!SOFT_CARON_BEFORE_EI.test(word) || NUMERAL_EURO_COMPOUND.test(word)) continue;
		const fix = word.replace(/([ďťňľ])(?=[eií])/giu, (softChar) => SOFT_TO_PLAIN[softChar] ?? softChar);
		if (fix === word) continue;
		issues.push({
			rule: "soft-caron-before-ei",
			found: word,
			fix,
			why: `Before e, i, and í, Slovak writes plain d, t, n, l with no caron ("${fix}", never "${word}").`,
		});
	}

	return { verified: !!lookup?.isVerifiedExample(clean), issues };
}

/** The checker's findings as one line for the tutor, or null when it has nothing to say. */
export const OWN_REPLY_NOTE = "[Checker on your own reply";

export const OWN_REPLY_THEN =
	"The learner already sees your reply, so do not write it again. Add one short line that gives the corrected form. If this held a call, it is not committed yet: make the same call again after that line, with no new question in the text.";

const CONTRAST_MARK = /(?<!\p{L})(not|never|wrong|instead|wrote|nie|nikdy|nesprávne|zle|namiesto)(?!\p{L})|[✗→]|~~/iu;

/**
 * The tutor's own Slovak, checked before its reply is committed. A hit the
 * learner wrote is a quote, and a hit set against its fix in the same
 * sentence, with a word that marks it wrong or replaced ("not bez mňa but
 * bezo mňa"), is a contrast; neither is the tutor's slip. A fix elsewhere in
 * the reply does not excuse it: "bezo mňa ... bezo mnou = without me" is two
 * claims. Only rules with one right answer count.
 */
export function ownReplyNote(
	reply: string,
	learnerText: string,
	lookup?: SlovakLookup,
	then = OWN_REPLY_THEN,
): string | null {
	const fold = (s: string) => s.normalize("NFC").toLocaleLowerCase("sk").replace(/\s+/gu, " ");
	const said = fold(learnerText);
	const sentences = reply.split(/(?<=[.!?])\s+|\n+/u).map(fold);
	const contrasted = (found: string, fix: string) =>
		sentences.some((s) => s.includes(found) && s.includes(fix) && CONTRAST_MARK.test(s));
	const slips = checkSlovak(reply, lookup).issues.filter(
		(i) => i.fix && !said.includes(fold(i.found)) && !contrasted(fold(i.found), fold(i.fix)),
	);
	if (slips.length === 0) return null;
	const lines = slips.map((i) => `${i.found} → ${i.fix}: ${i.why}`);
	return `${OWN_REPLY_NOTE}, certain rules only: ${lines.join(" ")} ${then}]`;
}

export function checkerNote(check: {
	verified: boolean;
	issues: readonly { found: string; fix?: string; why: string }[];
}): string | null {
	if (check.verified)
		return "[Checker: this is a verified dictionary example sentence. Its Slovak is correct; do not mark its Slovak wrong. Whether it answers the task is still yours to judge.]";
	if (check.issues.length === 0) return null;
	const lines = check.issues.map((i) => `${i.found}${i.fix ? ` → ${i.fix}` : ""}: ${i.why}`);
	return `[Checker, certain rules only: ${lines.join(" ")}]`;
}
