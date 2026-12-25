// Functional load: contrasts that carry more meaning matter more to intelligibility (Catford 1987; Munro & Derwing 2006).
// High-variability listening drills (HVPT) are from Logan et al. (1991) and Bradlow et al. (1997).

import slovakPairsJson from "../../curriculum/slovak/phonology-pairs.json";
import russianPairsJson from "../../curriculum/russian/phonology-pairs.json";
import estonianPairsJson from "../../curriculum/estonian/phonology-pairs.json";
import { rng, shuffle } from "./lesson.ts";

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
