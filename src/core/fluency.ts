// Timed-reading studies (Chang 2010; Taguchi et al. 2004) show gains on the practiced texts.
// The 4/3/2 idea comes from Maurice (1983) and Nation (1989).
// Studies support repeating the same content (Lambert, Kormos & Minn 2017; de Jong & Perfetti 2011).
// Thai & Boers (2016) and Boers (2014) also bear on it; Boers warns that pressure can cost accuracy.

import type { Cefr } from "./curriculum.ts";
import type { FreestyleLogEntry } from "./freestyle.ts";
import { rng, shuffle } from "./lesson.ts";
import { judgeSentence, type ListenLookup } from "./listen.ts";
import type { PronScore } from "./pronounce.ts";
import { entryLemma, exampleText, type LexiconEntry } from "./review.ts";

export const WPM_TARGET: Readonly<Record<Cefr, number>> = { A1: 60, A2: 80, B1: 100, B2: 130, C1: 160 };

export const REREAD_MAX_WPM = 450;

export function rereadTarget(history: readonly number[], level: Cefr): number {
	if (history.length === 0) return WPM_TARGET[level];
	if (history.length < 3) return history[history.length - 1]!;
	return [...history.slice(-3)].sort((a, b) => a - b)[1]!;
}

export function wordsPerMinute(words: number, ms: number): number {
	if (ms <= 0 || words <= 0) return 0;
	return Math.round(words / (ms / 60_000));
}

const REREAD_XP = 12;
const REREAD_FASTER_XP = 6;
const REREAD_QUESTION_XP = 5;

export function rereadXp(wpm: number, target: number, questionRight: boolean): number {
	const beat = questionRight && wpm > target && wpm <= REREAD_MAX_WPM;
	return REREAD_XP + (beat ? REREAD_FASTER_XP : 0) + (questionRight ? REREAD_QUESTION_XP : 0);
}

export interface RereadLogEntry {
	mode: "reread";
	storyId: string;
	at: string;
	day: string;
	words: number;
	ms: number;
	wpm: number;
	question: number;
	right: boolean;
	xp: number;
}

export interface FastItem {
	id: string;
	slug: string;
	lemma: string;
	sentence: string;
	translation: string;
	words: number;
	practiced: boolean;
}

export const FAST_COUNT = 6;
const FAST_MIN_WORDS = 3;
const FAST_MAX_WORDS = 9;
export const FAST_PASSES = 3;

export function fastWindows(words: number): number[] {
	const base = 900 + words * 430;
	return [Math.round(base * 1.6), Math.round(base * 1.25), base];
}

const FAST_PASS_XP = 2;
const FAST_SENTENCE_XP = 4;
const FAST_BONUS = 8;

export function fastXp(passesMade: number, sentencesMade: number, total: number): number {
	if (total === 0) return 0;
	return passesMade * FAST_PASS_XP + sentencesMade * FAST_SENTENCE_XP + FAST_BONUS;
}

export interface FastRep {
	itemId: string;
	slug: string;
	sentence: string;
	translation: string;
	passes: Array<{
		ms: number;
		window: number;
		made: boolean;
		inWindow?: boolean;
		unchecked?: boolean;
		speechMs?: number;
		heard?: string;
		match?: number;
		pron?: PronScore;
	}>;
}

export const FAST_MAX_WPS = 5;

export interface FastPace {
	sentences: number;
	first: number;
	last: number;
}

export function fastPace(reps: readonly FastRep[]): FastPace | null {
	let words = 0;
	let firstSec = 0;
	let lastSec = 0;
	let sentences = 0;
	for (const r of reps) {
		const a = r.passes[0];
		const b = r.passes[r.passes.length - 1];
		if (!a || !b || r.passes.length < FAST_PASSES || !a.made || !b.made) continue;
		const n = r.sentence.split(/\s+/).filter(Boolean).length;
		const fs = (a.speechMs ?? a.ms) / 1000;
		const ls = (b.speechMs ?? b.ms) / 1000;
		if (n === 0 || fs <= 0 || ls <= 0 || n / fs > FAST_MAX_WPS || n / ls > FAST_MAX_WPS) continue;
		words += n;
		firstSec += fs;
		lastSec += ls;
		sentences++;
	}
	if (sentences === 0) return null;
	const round = (x: number) => Math.round(x * 10) / 10;
	return { sentences, first: round(words / firstSec), last: round(words / lastSec) };
}

export interface FastLogEntry {
	mode: "fast";
	at: string;
	day: string;
	ms?: number;
	reps: FastRep[];
	passesMade: number;
	sentencesMade: number;
	xp: number;
}

export type FluencyLogEntry = RereadLogEntry | FastLogEntry | FreestyleLogEntry;

interface PickKnownOptions {
	seed: number;
	count?: number;
	recent?: ReadonlySet<string>;
	practiced?: ReadonlySet<string>;
	scan?: number;
}

export function pickKnown(entries: readonly LexiconEntry[], lookup: ListenLookup, opts: PickKnownOptions): FastItem[] {
	const rand = rng(opts.seed);
	const count = opts.count ?? FAST_COUNT;
	const scan = opts.scan ?? 5000;
	type Found = { entry: LexiconEntry; index: number; hardest: number; words: number };
	const practiced: Found[] = [];
	const rest: Found[] = [];
	const usedSlug = new Set<string>();
	const usedText = new Set<string>();
	const textOf = (sk: string) =>
		sk
			.toLocaleLowerCase("sk-SK")
			.replace(/[^\p{L}\p{N}]+/gu, " ")
			.trim();
	const judge = (entry: LexiconEntry, i: number): Found | null => {
		const ex = entry.examples[i];
		if (!ex?.en || ex.rejected) return null;
		if (usedSlug.has(entry.slug) || usedText.has(textOf(exampleText(ex)))) return null;
		const judged = judgeSentence(exampleText(ex), lookup);
		if (judged.words < FAST_MIN_WORDS || judged.words > FAST_MAX_WORDS || judged.stretch.length > 0) return null;
		return { entry, index: i, hardest: judged.hardest, words: judged.words };
	};
	const take = (list: Found[], f: Found) => {
		list.push(f);
		usedSlug.add(f.entry.slug);
		usedText.add(textOf(exampleText(f.entry.examples[f.index]!)));
	};
	if (opts.practiced?.size) {
		const bySlug = new Map(entries.map((e) => [e.slug, e]));
		for (const id of shuffle([...opts.practiced], rand)) {
			if (practiced.length >= count) break;
			const at = id.lastIndexOf("#");
			const entry = bySlug.get(id.slice(0, at));
			const i = Number(id.slice(at + 1));
			if (!entry || !Number.isInteger(i)) continue;
			const f = judge(entry, i);
			if (f) take(practiced, f);
		}
	}
	let looked = 0;
	outer: for (const entry of shuffle(
		entries.filter((e) => e.examples.some((x) => x.en)),
		rand,
	)) {
		if (usedSlug.has(entry.slug)) continue;
		for (const i of shuffle(
			entry.examples.map((_, k) => k),
			rand,
		)) {
			const id = `${entry.slug}#${i}`;
			if (opts.recent?.has(id)) continue;
			looked++;
			if (looked > scan) break outer;
			const f = judge(entry, i);
			if (!f) continue;
			take(rest, f);
			break;
		}
		if (rest.length >= count * 3) break;
	}
	rest.sort((a, b) => a.hardest - b.hardest || a.words - b.words);
	const chosen = [...practiced, ...rest].slice(0, count);
	return shuffle(chosen, rand).map((f) => {
		const ex = f.entry.examples[f.index]!;
		return {
			id: `${f.entry.slug}#${f.index}`,
			slug: f.entry.slug,
			lemma: entryLemma(f.entry),
			sentence: exampleText(ex),
			translation: ex.en,
			words: f.words,
			practiced: opts.practiced?.has(`${f.entry.slug}#${f.index}`) ?? false,
		};
	});
}
