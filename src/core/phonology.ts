// Functional load: contrasts that carry more meaning matter more to intelligibility (Catford 1987; Munro & Derwing 2006).
// Perceptual assimilation of second-language contrasts (PAM-L2) is described by Best (1995) and Best & Tyler (2007).
// High-variability listening drills (HVPT) are from Logan et al. (1991) and Bradlow et al. (1997).

import slovakPairsJson from "../../curriculum/slovak/phonology-pairs.json";
import russianPairsJson from "../../curriculum/russian/phonology-pairs.json";
import estonianPairsJson from "../../curriculum/estonian/phonology-pairs.json";
import { rng, shuffle } from "./lesson.ts";
import { getSoundNote } from "./sound-notes.ts";

export type PhonologyFamily = string;

interface PhonologyFamilyDecl {
	id: string;
	label: string;
}

interface PhonologyDataset {
	language: string;
	version: number;
	families: PhonologyFamilyDecl[];
	pairs: PhonologyPair[];
}

export type FunctionalLoadLevel = "high" | "medium" | "low";

export interface PhonologyPair {
	id: string;
	family: PhonologyFamily;
	a: string;
	b: string;
	ipaA: string;
	ipaB: string;
	meaningA: string;
	meaningB: string;
	contrast: string;
	functionalLoad: FunctionalLoadLevel;
	cue: string;
	exampleA: string;
	exampleB: string;
}

interface PamPriority {
	category: "SC" | "TC" | "CG" | "UC";
	priority: "high" | "medium" | "low";
	rationale: string;
}

export interface EarGymExercise {
	pairId: string;
	family: PhonologyFamily;
	targetWord: string;
	targetMeaning: string;
	targetIpa: string;
	targetMember: "a" | "b";
	distractorWord: string;
	distractorMeaning: string;
	distractorIpa: string;
	options: Array<{ word: string; meaning: string; isCorrect: boolean }>;
	contrast: string;
	cue: string;
	functionalLoad: FunctionalLoadLevel;
	genderPrompt: "female" | "male";
}

export function getFunctionalWeight(phoneme: string, languageId: string | undefined): number {
	const load = getSoundNote(phoneme, languageId)?.functionalLoad ?? "medium";
	switch (load) {
		case "high":
			return 1.5;
		case "low":
			return 0.3;
		case "medium":
		default:
			return 1.0;
	}
}

export function functionalLoadWeightedScore(
	phonemes: ReadonlyArray<{ p: string; score: number }>,
	languageId: string | undefined,
): number {
	if (!phonemes.length) return 0;
	let weightedSum = 0;
	let totalWeight = 0;

	for (const p of phonemes) {
		const w = getFunctionalWeight(p.p, languageId);
		weightedSum += p.score * w;
		totalWeight += w;
	}

	return totalWeight > 0 ? Math.round(weightedSum / totalWeight) : 0;
}

export function getPamContrastPriority(family: PhonologyFamily, knownLanguages: readonly string[] = []): PamPriority {
	const langs = new Set(knownLanguages.map((l) => l.toLowerCase()));

	if (family === "vowel_length") {
		const hasVowelLength = ["et", "fi", "cs", "hu", "de", "ar", "ja"].some((l) => langs.has(l));
		if (hasVowelLength) {
			return {
				category: "TC",
				priority: "low",
				rationale: "Your known language possesses phonemic vowel quantity. Perception and production transfer readily.",
			};
		}
		return {
			category: "SC",
			priority: "high",
			rationale:
				"Your background lacks phonemic vowel duration. Learners often substitute vowel quality for length. High priority drill.",
		};
	}

	if (family === "palatals") {
		if (langs.has("cs")) {
			return {
				category: "TC",
				priority: "low",
				rationale: "Czech shares ť, ď, ň with Slovak. Contrast transfers readily.",
			};
		}
		if (langs.has("hu")) {
			return {
				category: "TC",
				priority: "low",
				rationale: "Hungarian ty, gy, ny share the exact palatal place of articulation with Slovak ť, ď, ň.",
			};
		}
		const hasSlavic = ["ru", "uk", "pl", "be"].some((l) => langs.has(l));
		if (hasSlavic) {
			return {
				category: "CG",
				priority: "medium",
				rationale:
					"Palatal contrasts exist in your background. Focus on Slovak's dorsal tongue contact without Russian-style iotation.",
			};
		}
		return {
			category: "SC",
			priority: "high",
			rationale:
				"Tongue-blade palatal stops assimilate into native dental/alveolar stops. Critical contrast for verb endings and noun cases.",
		};
	}

	if (family === "syllabic_liquids") {
		const hasCzechOrSouthSlavic = ["cs", "hr", "sr", "sl", "mk"].some((l) => langs.has(l));
		if (hasCzechOrSouthSlavic) {
			return {
				category: "TC",
				priority: "low",
				rationale: "Syllabic liquids acting as syllable nuclei are familiar from your background.",
			};
		}
		return {
			category: "UC",
			priority: "high",
			rationale:
				"Consonants acting as vowels without helping vowels are unfamiliar. Practice sustaining trills and laterals directly.",
		};
	}

	if (family === "diphthongs") {
		return {
			category: "CG",
			priority: "medium",
			rationale: "Rising diphthong [uɔ] must not glide into standard English 'oh' (/oʊ/).",
		};
	}

	return {
		category: "CG",
		priority: "medium",
		rationale: "Neutralized at word boundaries by regressive assimilation (*spodobovanie*).",
	};
}

interface AssimilationRule {
	target: string;
	phonetic: string;
	rule: string;
}

const KNOWN_ASSIMILATIONS: Record<string, AssimilationRule> = {
	včera: {
		target: "včera",
		phonetic: "ftʃɛra",
		rule: "Regressive devoicing: 'v' before voiceless 'č' becomes voiceless [f].",
	},
	ťažko: {
		target: "ťažko",
		phonetic: "caʃkɔ",
		rule: "Regressive devoicing: 'ž' before voiceless 'k' becomes voiceless [ʃ].",
	},
	vchod: {
		target: "vchod",
		phonetic: "fxɔt",
		rule: "Regressive devoicing: 'v' before voiceless 'ch' [x] becomes [f].",
	},
	všetko: {
		target: "všetko",
		phonetic: "fʃɛtkɔ",
		rule: "Regressive devoicing: 'v' before voiceless 'š' becomes [f].",
	},
	chlap: {
		target: "chlap",
		phonetic: "xlap",
		rule: "Word-final devoicing: word ends in voiceless stop [p].",
	},
	dub: {
		target: "dub",
		phonetic: "dup",
		rule: "Word-final devoicing: final 'b' sounds like [p] in isolation.",
	},
	hrad: {
		target: "hrad",
		phonetic: "ɦrat",
		rule: "Word-final devoicing: final 'd' sounds like [t] in isolation.",
	},
};

export function getVoicingAssimilationNotes(word: string): AssimilationRule | null {
	const clean = word
		.trim()
		.toLowerCase()
		.replace(/[.,!?;:]/g, "");
	return KNOWN_ASSIMILATIONS[clean] ?? null;
}

const BUNDLED_DATASETS: Record<string, PhonologyDataset> = {
	[slovakPairsJson.language]: slovakPairsJson as unknown as PhonologyDataset,
	[russianPairsJson.language]: russianPairsJson as unknown as PhonologyDataset,
	[estonianPairsJson.language]: estonianPairsJson as unknown as PhonologyDataset,
};

export function getPhonologyData(languageId: string | undefined): PhonologyDataset | null {
	return (languageId && BUNDLED_DATASETS[languageId]) || null;
}

export function getPhonologyPairs(
	languageId: string,
	opts: { family?: PhonologyFamily; minFunctionalLoad?: FunctionalLoadLevel } = {},
): PhonologyPair[] {
	const dataset = getPhonologyData(languageId);
	if (!dataset) return [];
	return dataset.pairs.filter((p) => {
		if (opts.family && p.family !== opts.family) return false;
		if (opts.minFunctionalLoad === "high" && p.functionalLoad !== "high") return false;
		if (opts.minFunctionalLoad === "medium" && p.functionalLoad === "low") return false;
		return true;
	});
}

export function createEarGymExercise(pair: PhonologyPair, seed: number = 0): EarGymExercise {
	const isB = seed % 2 === 1;
	const isMale = Math.floor(seed / 2) % 2 === 1;

	const targetWord = isB ? pair.b : pair.a;
	const targetMeaning = isB ? pair.meaningB : pair.meaningA;
	const targetIpa = isB ? pair.ipaB : pair.ipaA;
	const targetMember = isB ? "b" : "a";

	const distractorWord = isB ? pair.a : pair.b;
	const distractorMeaning = isB ? pair.meaningA : pair.meaningB;
	const distractorIpa = isB ? pair.ipaA : pair.ipaB;

	const options =
		seed % 3 === 0
			? [
					{ word: targetWord, meaning: targetMeaning, isCorrect: true },
					{ word: distractorWord, meaning: distractorMeaning, isCorrect: false },
				]
			: [
					{ word: distractorWord, meaning: distractorMeaning, isCorrect: false },
					{ word: targetWord, meaning: targetMeaning, isCorrect: true },
				];

	return {
		pairId: pair.id,
		family: pair.family,
		targetWord,
		targetMeaning,
		targetIpa,
		targetMember,
		distractorWord,
		distractorMeaning,
		distractorIpa,
		options,
		contrast: pair.contrast,
		cue: pair.cue,
		functionalLoad: pair.functionalLoad,
		genderPrompt: isMale ? "male" : "female",
	};
}

export const EAR_GYM_ROUND = 10;

const EAR_GYM_XP_PER_RIGHT = 2;
const EAR_GYM_XP_PERFECT = 5;

export function earGymXp(correct: number, total: number): number {
	if (total <= 0) return 0;
	return correct * EAR_GYM_XP_PER_RIGHT + (correct === total ? EAR_GYM_XP_PERFECT : 0);
}

function pickRoundPairs(pool: readonly PhonologyPair[], size: number, rand: () => number): PhonologyPair[] {
	if (pool.length === 0) return [];
	if (pool.length === 1) return Array.from({ length: size }, () => pool[0]!);
	const result: PhonologyPair[] = [];
	let lastId = "";
	while (result.length < size) {
		const shuffled = shuffle(pool, rand);
		for (const p of shuffled) {
			if (p.id === lastId && pool.length > 1) continue;
			result.push(p);
			lastId = p.id;
			if (result.length >= size) break;
		}
	}
	return result;
}

export function earGymRound(
	pool: readonly PhonologyPair[],
	seed: number,
	size: number = EAR_GYM_ROUND,
): EarGymExercise[] {
	if (pool.length === 0) return [];
	const rand = rng(seed);
	return pickRoundPairs(pool, size, rand).map((pair) => createEarGymExercise(pair, Math.floor(rand() * 4)));
}

interface ContrastSpans {
	a: [start: number, end: number];
	b: [start: number, end: number];
}

export function contrastSpans(pair: Pick<PhonologyPair, "a" | "b" | "contrast">): ContrastSpans | null {
	const [left, right] = (pair.contrast.split(",")[0] ?? "").split(" and ").map((piece) => piece.trim().toLowerCase());
	if (!left || !right) return null;
	const a = pair.a.toLowerCase();
	const b = pair.b.toLowerCase();
	let shared = 0;
	while (shared < a.length && shared < b.length && a[shared] === b[shared]) shared++;
	const find = (word: string, piece: string): [number, number] | null => {
		for (let i = Math.min(shared, word.length - piece.length); i >= Math.max(0, shared - piece.length); i--) {
			if (word.startsWith(piece, i)) return [i, i + piece.length];
		}
		return null;
	};
	const spanA = find(a, left);
	const spanB = find(b, right);
	return spanA && spanB ? { a: spanA, b: spanB } : null;
}
