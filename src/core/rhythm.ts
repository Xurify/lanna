// Stress deafness in second-language listeners depends on whether the language has fixed or variable stress (Dupoux et al. 2001, 2008).
// Slovak phonotactics and the Rhythmic Law are described by Kráľ (1988), Pauliny (1979) and Rubach (1993).

type SyllableQuantity = "short" | "long";

export interface Syllable {
	index: number;
	text: string;
	nucleus: string;
	quantity: SyllableQuantity;
}

interface NucleusSpan {
	nucleus: string;
	quantity: SyllableQuantity;
	start: number;
	end: number;
}

interface RhythmicLawResult {
	form: string;
	shortened: boolean;
	stem: string;
	stemQuantity: SyllableQuantity;
	suffixOriginal: string;
	suffixApplied: string;
	explanation: string;
}

export interface RhythmicAnalysis {
	word: string;
	syllables: Syllable[];
	hasViolation: boolean;
	isException: boolean;
	exceptionReason?: string;
	violations: Array<{ first: Syllable; second: Syllable }>;
	explanation: string;
	suggestion?: string;
}

const VOWELS_SHORT = new Set(["a", "ä", "e", "i", "y", "o", "u"]);
const VOWELS_LONG = new Set(["á", "é", "í", "ý", "ó", "ú"]);

const LIQUIDS_SHORT = new Set(["r", "l"]);
const LIQUIDS_LONG = new Set(["ŕ", "ĺ"]);

function isVowel(char: string): boolean {
	const c = char.toLowerCase();
	return VOWELS_SHORT.has(c) || VOWELS_LONG.has(c) || c === "ô";
}

function isConsonant(char: string): boolean {
	const c = char.toLowerCase();
	return /[\p{L}]/u.test(c) && !isVowel(c);
}

export function findNuclei(word: string): NucleusSpan[] {
	const w = word.toLowerCase().normalize("NFC");
	const nuclei: NucleusSpan[] = [];
	let i = 0;

	while (i < w.length) {
		const c = w[i]!;

		if (c === "o" && i + 1 < w.length && w[i + 1] === "u" && (i + 2 === w.length || !/[\p{L}]/u.test(w[i + 2]!))) {
			nuclei.push({
				nucleus: "ou",
				quantity: "short",
				start: i,
				end: i + 2,
			});
			i += 2;
			continue;
		}

		if (c === "i" && i + 1 < w.length && "aeu".includes(w[i + 1]!)) {
			nuclei.push({
				nucleus: w.slice(i, i + 2),
				quantity: "long",
				start: i,
				end: i + 2,
			});
			i += 2;
			continue;
		}

		if (c === "ô") {
			nuclei.push({
				nucleus: "ô",
				quantity: "long",
				start: i,
				end: i + 1,
			});
			i++;
			continue;
		}

		if (VOWELS_LONG.has(c)) {
			nuclei.push({
				nucleus: c,
				quantity: "long",
				start: i,
				end: i + 1,
			});
			i++;
			continue;
		}

		if (VOWELS_SHORT.has(c)) {
			nuclei.push({
				nucleus: c,
				quantity: "short",
				start: i,
				end: i + 1,
			});
			i++;
			continue;
		}

		if (LIQUIDS_SHORT.has(c) || LIQUIDS_LONG.has(c)) {
			const prevIsConsonant = i === 0 || isConsonant(w[i - 1]!);
			const nextIsConsonant = i + 1 === w.length || isConsonant(w[i + 1]!);

			if (prevIsConsonant && nextIsConsonant && w.length > 1) {
				const isLong = LIQUIDS_LONG.has(c);
				nuclei.push({
					nucleus: c,
					quantity: isLong ? "long" : "short",
					start: i,
					end: i + 1,
				});
				i++;
				continue;
			}
		}

		i++;
	}

	return nuclei;
}

function splitConsonants(cluster: string): string[] {
	const result: string[] = [];
	let j = 0;
	const lower = cluster.toLowerCase();
	while (j < cluster.length) {
		const two = lower.slice(j, j + 2);
		if (two === "ch" || two === "dz" || two === "dž") {
			result.push(cluster.slice(j, j + 2));
			j += 2;
		} else {
			result.push(cluster.slice(j, j + 1));
			j++;
		}
	}
	return result;
}

export function segmentSyllables(word: string): Syllable[] {
	const clean = word.trim().normalize("NFC");
	if (!clean) return [];

	const nuclei = findNuclei(clean);
	if (nuclei.length === 0) {
		return [{ index: 0, text: clean, nucleus: "", quantity: "short" }];
	}

	const syllables: Syllable[] = [];

	for (let i = 0; i < nuclei.length; i++) {
		const cur = nuclei[i]!;
		let start = 0;
		let end = clean.length;

		if (i === 0) {
			start = 0;
		} else {
			const prev = nuclei[i - 1]!;
			const betweenCluster = clean.slice(prev.end, cur.start);
			const consonantUnits = splitConsonants(betweenCluster);
			if (consonantUnits.length <= 1) {
				start = prev.end;
			} else {
				start = prev.end + consonantUnits[0]!.length;
			}
		}

		if (i < nuclei.length - 1) {
			const next = nuclei[i + 1]!;
			const betweenCluster = clean.slice(cur.end, next.start);
			const consonantUnits = splitConsonants(betweenCluster);
			if (consonantUnits.length <= 1) {
				end = cur.end;
			} else {
				end = cur.end + consonantUnits[0]!.length;
			}
		} else {
			end = clean.length;
		}

		syllables.push({
			index: i,
			text: clean.slice(start, end),
			nucleus: cur.nucleus,
			quantity: cur.quantity,
		});
	}

	return syllables;
}

export function isLongQuantity(text: string): boolean {
	const nuclei = findNuclei(text);
	if (nuclei.length === 0) return false;
	return nuclei[nuclei.length - 1]!.quantity === "long";
}

export function shortenEnding(suffix: string): string {
	let s = suffix;

	s = s.replace(/ia/g, "a");
	s = s.replace(/ie/g, "e");
	s = s.replace(/iu/g, "u");
	s = s.replace(/ô/g, "o");

	s = s.replace(/á/g, "a");
	s = s.replace(/é/g, "e");
	s = s.replace(/í/g, "i");
	s = s.replace(/ó/g, "o");
	s = s.replace(/ú/g, "u");
	s = s.replace(/ý/g, "y");

	return s;
}

export function applyRhythmicLaw(stem: string, suffix: string): RhythmicLawResult {
	const stemNuclei = findNuclei(stem);
	const lastStemNucleus = stemNuclei.length > 0 ? stemNuclei[stemNuclei.length - 1]! : null;
	const stemIsLong = lastStemNucleus?.quantity === "long";

	const suffixNuclei = findNuclei(suffix);
	const firstSuffixNucleus = suffixNuclei.length > 0 ? suffixNuclei[0]! : null;
	const suffixIsLong = firstSuffixNucleus?.quantity === "long";

	if (stemIsLong && suffixIsLong) {
		const shortenedSuffix = shortenEnding(suffix);
		return {
			form: `${stem}${shortenedSuffix}`,
			shortened: true,
			stem,
			stemQuantity: "long",
			suffixOriginal: suffix,
			suffixApplied: shortenedSuffix,
			explanation: `Rhythmic shortening applied: long stem '${stem}' causes long suffix '${suffix}' to shorten to '${shortenedSuffix}'. Two long syllables cannot occur in succession.`,
		};
	}

	return {
		form: `${stem}${suffix}`,
		shortened: false,
		stem,
		stemQuantity: stemIsLong ? "long" : "short",
		suffixOriginal: suffix,
		suffixApplied: suffix,
		explanation: stemIsLong
			? `No shortening: suffix '${suffix}' is already short.`
			: `No shortening: stem '${stem}' is short, so long suffix '${suffix}' remains long.`,
	};
}

const EXCEPTION_PATTERNS: Array<{ regex: RegExp; reason: string }> = [
	{
		regex: /(?:páv|líšč|orl|vtáč|kamzíč|žab)(?:í|ie|ia)/i,
		reason: "Adjectives made from animal names keep the long ending, like páví",
	},
	{ regex: /(?:líst|prút|skál|tŕn)ie/i, reason: "Neuter nouns that end in -ie keep the long ending, like lístie" },
	{ regex: /básní$/i, reason: "The genitive plural ending -í stays long, like básní" },
	{
		regex: /ia(?:c|ci|ca|ce)?$/i,
		reason:
			"Verbs keep -ia in the third person plural and in the forms built on it, like chvália, chváliac and chváliaci",
	},
];

export function analyzeRhythmicLaw(word: string): RhythmicAnalysis {
	const clean = word.trim().normalize("NFC");
	const syllables = segmentSyllables(clean);
	const violations: Array<{ first: Syllable; second: Syllable }> = [];

	for (let i = 0; i < syllables.length - 1; i++) {
		const cur = syllables[i]!;
		const next = syllables[i + 1]!;
		if (cur.quantity === "long" && next.quantity === "long") {
			violations.push({ first: cur, second: next });
		}
	}

	let isException = false;
	let exceptionReason: string | undefined;

	if (violations.length > 0) {
		for (const pat of EXCEPTION_PATTERNS) {
			if (pat.regex.test(clean)) {
				isException = true;
				exceptionReason = pat.reason;
				break;
			}
		}
	}

	const hasViolation = violations.length > 0 && !isException;

	let suggestion: string | undefined;
	let explanation = "Follows the rhythm rule.";
	if (hasViolation) {
		const pair = violations[0]!;
		const shortNuc = shortenEnding(pair.second.nucleus);
		const at = pair.second.text.toLowerCase().indexOf(pair.second.nucleus);
		const written = at < 0 ? "" : pair.second.text.slice(at, at + pair.second.nucleus.length);
		const shortWritten =
			written === written.toUpperCase() && written !== written.toLowerCase() ? shortNuc.toUpperCase() : shortNuc;
		const fixedSecondText =
			at < 0
				? pair.second.text
				: pair.second.text.slice(0, at) + shortWritten + pair.second.text.slice(at + written.length);
		suggestion = syllables.map((s, idx) => (idx === pair.second.index ? fixedSecondText : s.text)).join("");
		explanation = `${pair.first.text} and ${pair.second.text} are both long, so the second one turns short.`;
	} else if (isException) {
		explanation = `${exceptionReason}.`;
	}

	return {
		word: clean,
		syllables,
		hasViolation,
		isException,
		exceptionReason,
		violations,
		explanation,
		suggestion,
	};
}

export function formatStressCadence(text: string): string {
	const normalized = text.normalize("NFC");
	const tokens = normalized.split(/(\s+|[.,!?;:"'—–]+)/);
	const vowellessPreps = new Set(["v", "z", "s", "k"]);
	const vocalicPreps = new Set([
		"na",
		"do",
		"za",
		"po",
		"pri",
		"od",
		"ku",
		"zo",
		"vo",
		"so",
		"o",
		"u",
		"cez",
		"pre",
		"pod",
		"nad",
		"pred",
		"bez",
	]);

	const result: string[] = [];
	let prevVocalicPrep = false;

	for (const token of tokens) {
		if (!token.trim() || !/[\p{L}]/u.test(token)) {
			result.push(token);
			continue;
		}

		const lower = token.toLowerCase();

		if (vowellessPreps.has(lower)) {
			result.push(token);
			prevVocalicPrep = false;
			continue;
		}

		if (vocalicPreps.has(lower)) {
			result.push(`ˈ${token}`);
			prevVocalicPrep = true;
			continue;
		}

		if (prevVocalicPrep) {
			prevVocalicPrep = false;
			const syllables = segmentSyllables(token);
			if (syllables.length <= 1) {
				result.push(token);
			} else {
				result.push(syllables.map((s) => s.text).join("-"));
			}
			continue;
		}

		const syllables = segmentSyllables(token);
		if (syllables.length <= 1) {
			result.push(`ˈ${token}`);
		} else {
			result.push(`ˈ${syllables.map((s) => s.text).join("-")}`);
		}
	}

	return result.join("");
}

export function hasRhythmPage(languageId?: string): boolean {
	return languageId === "slovak";
}
