// Van Zeeland & Schmitt (2013) found about 95% known words comfortable for listening.
// Repeated meetings help words stick (Webb 2007).

import { LISTEN_FLOOR } from "./listen.ts";
import type { StoryToken } from "./reading.ts";
import { coverageBand } from "./watch.ts";

export interface FragmentLine {
	start: number;
	end: number;
	words: number;
	fresh: number;
	beyond?: number;
	u?: string[];
	stop?: boolean;
}

export type FragmentLex = Record<string, { lemma: string; gloss: string; rank?: number }>;

export function lineFacts(
	segments: readonly { start: number; end: number; sk: string; tokens: readonly StoryToken[] }[],
	rankOf: (slug: string) => number | undefined = () => undefined,
): { lines: FragmentLine[]; lex: FragmentLex } {
	const lex: FragmentLex = {};
	const lines = segments.map((s): FragmentLine => {
		const words = s.tokens.filter((t) => t.word);
		const fresh = words.filter((t) => t.fresh || t.assumed);
		const beyond = fresh.filter((t) => t.fresh).length;
		const u: string[] = [];
		for (const t of fresh) {
			if (!t.slug || !t.lemma || !t.gloss) continue;
			u.push(t.slug);
			if (!lex[t.slug]) {
				const rank = rankOf(t.slug);
				lex[t.slug] = { lemma: t.lemma, gloss: t.gloss, ...(rank !== undefined ? { rank } : {}) };
			}
		}
		return {
			start: s.start,
			end: s.end,
			words: words.length,
			fresh: fresh.length,
			...(beyond !== fresh.length ? { beyond } : {}),
			...(u.length ? { u } : {}),
			...(/[.!?…]["')»]*\s*$/.test(s.sk.trim()) ? { stop: true } : {}),
		};
	});
	return { lines, lex };
}

interface NewWord {
	slug: string;
	lemma: string;
	gloss: string;
	count: number;
}

interface FragmentStats {
	from: number;
	to: number;
	start: number;
	end: number;
	sec: number;
	words: number;
	fresh: number;
	coverage: number;
	expected: number;
	wpm: number;
	newWords: NewWord[];
	recurring: number;
	value: number;
}

export const FRAGMENT_MIN_SEC = 45;
export const FRAGMENT_MAX_SEC = 180;
export const FRAGMENT_PICK_MAX_SEC = 480;
export const FRAGMENT_PICK_MIN_SEC = 20;
export const FRAGMENT_SOURCE_MAX_SEC = 3 * 3600;
const IDEAL_SEC = 110;
const PAUSE_SEC = 0.7;
const MAX_VALUE_WORDS = 14;

export function wordWeight(rank: number | undefined): number {
	if (rank === undefined) return 0.35;
	if (rank <= 1500) return 1;
	if (rank <= 4000) return 0.75;
	if (rank <= 8000) return 0.5;
	return 0.3;
}

export function recurrenceFactor(count: number): number {
	return 1 + 0.35 * (Math.min(count, 4) - 1);
}

function statsOf(
	lines: readonly FragmentLine[],
	lex: FragmentLex,
	from: number,
	to: number,
	counts: ReadonlyMap<string, number>,
	words: number,
	fresh: number,
	beyond: number,
): FragmentStats {
	const start = lines[from]!.start;
	const end = lines[to]!.end;
	const sec = Math.max(1, end - start);
	const ranked = [...counts]
		.map(([slug, count]) => ({
			slug,
			lemma: lex[slug]?.lemma ?? slug,
			gloss: lex[slug]?.gloss ?? "",
			count,
			w: wordWeight(lex[slug]?.rank) * recurrenceFactor(count),
		}))
		.sort((a, b) => b.w - a.w || b.count - a.count || a.slug.localeCompare(b.slug));
	let value = 0;
	ranked.slice(0, MAX_VALUE_WORDS).forEach((w, i) => {
		value += w.w * 0.92 ** i;
	});
	return {
		from,
		to,
		start,
		end,
		sec,
		words,
		fresh,
		coverage: words === 0 ? 1 : (words - fresh) / words,
		expected: words === 0 ? 1 : (words - beyond) / words,
		wpm: Math.round((words / sec) * 60),
		newWords: ranked.map(({ w: _w, ...rest }): NewWord => rest),
		recurring: ranked.filter((w) => w.count >= 2).length,
		value: Math.round(value * 100) / 100,
	};
}

export function rangeStats(
	lines: readonly FragmentLine[],
	lex: FragmentLex,
	from: number,
	to: number,
): FragmentStats | null {
	if (!lines.length || from < 0 || to < from || to >= lines.length) return null;
	const counts = new Map<string, number>();
	let words = 0;
	let fresh = 0;
	let beyond = 0;
	for (let i = from; i <= to; i++) {
		const l = lines[i]!;
		words += l.words;
		fresh += l.fresh;
		beyond += l.beyond ?? l.fresh;
		for (const s of l.u ?? []) counts.set(s, (counts.get(s) ?? 0) + 1);
	}
	return statsOf(lines, lex, from, to, counts, words, fresh, beyond);
}

const clamp01 = (x: number) => Math.max(0, Math.min(1, x));

export function comprehension(coverage: number): number {
	const near = 0.05 * clamp01(coverage / 0.85);
	if (coverage < 0.85) return near;
	if (coverage < 0.9) return Math.max(near, 0.6 * clamp01((coverage - 0.85) / 0.05));
	if (coverage < LISTEN_FLOOR) return 0.6 + 0.4 * clamp01((coverage - 0.9) / (LISTEN_FLOOR - 0.9));
	if (coverage <= 0.97) return 1;
	if (coverage <= 0.99) return 1 - 0.5 * clamp01((coverage - 0.97) / 0.02);
	return 0.2;
}

export const IN_REACH = 0.88;

export function density(wpm: number): number {
	if (wpm < 40) return 0;
	if (wpm < 90) return (wpm - 40) / 50;
	if (wpm <= 200) return 1;
	return 0.8;
}

export function lengthFactor(sec: number): number {
	return Math.max(0.7, 1 - (0.3 * Math.abs(sec - IDEAL_SEC)) / 70);
}

function fragmentScore(s: FragmentStats): number {
	return (
		Math.round(comprehension(s.coverage) * density(s.wpm) * lengthFactor(s.sec) * Math.sqrt(0.4 + s.value) * 1000) /
		1000
	);
}

export interface Fragment extends FragmentStats {
	score: number;
	band: string;
}

interface FragmentOptions {
	max?: number;
	minSec?: number;
	maxSec?: number;
}

export function bestFragments(
	lines: readonly FragmentLine[],
	lex: FragmentLex,
	opts: FragmentOptions = {},
): Fragment[] {
	const minSec = opts.minSec ?? FRAGMENT_MIN_SEC;
	const maxSec = opts.maxSec ?? FRAGMENT_MAX_SEC;
	const n = lines.length;
	if (!n) return [];
	const pauseBefore = (i: number) =>
		i === 0 || lines[i]!.start - lines[i - 1]!.end >= PAUSE_SEC || lines[i - 1]!.stop === true;
	const pauseAfter = (i: number) =>
		i === n - 1 || lines[i + 1]!.start - lines[i]!.end >= PAUSE_SEC || lines[i]!.stop === true;
	const starts = lines.map((_, i) => pauseBefore(i));
	const ends = lines.map((_, i) => pauseAfter(i));
	const loose = starts.filter(Boolean).length < n / 12 || ends.filter(Boolean).length < n / 12;
	const found: Fragment[] = [];
	for (let i = 0; i < n; i++) {
		if (!loose && !starts[i]) continue;
		const counts = new Map<string, number>();
		let words = 0;
		let fresh = 0;
		let beyond = 0;
		for (let j = i; j < n; j++) {
			const l = lines[j]!;
			if (l.end - lines[i]!.start > maxSec) break;
			words += l.words;
			fresh += l.fresh;
			beyond += l.beyond ?? l.fresh;
			for (const s of l.u ?? []) counts.set(s, (counts.get(s) ?? 0) + 1);
			if (l.end - lines[i]!.start < minSec || (!loose && !ends[j])) continue;
			const stats = statsOf(lines, lex, i, j, counts, words, fresh, beyond);
			const score = fragmentScore(stats);
			if (score > 0) found.push({ ...stats, score, band: coverageBand(stats.coverage).title });
		}
	}
	found.sort((a, b) => b.score - a.score || a.start - b.start);
	const out: Fragment[] = [];
	for (const f of found) {
		if (out.length >= (opts.max ?? 5)) break;
		if (out.some((o) => f.from <= o.to && o.from <= f.to)) continue;
		out.push(f);
	}
	return out;
}

export function heatStrip(lines: readonly FragmentLine[], totalSec: number, buckets: number): Array<number | null> {
	const words = new Array<number>(buckets).fill(0);
	const fresh = new Array<number>(buckets).fill(0);
	if (totalSec <= 0) return words.map(() => null);
	for (const l of lines) {
		const b = Math.min(buckets - 1, Math.max(0, Math.floor(((l.start + l.end) / 2 / totalSec) * buckets)));
		words[b]! += l.words;
		fresh[b]! += l.fresh;
	}
	return words.map((w, i) => (w < 3 ? null : (w - fresh[i]!) / w));
}

export function linesIn(
	lines: readonly FragmentLine[],
	startSec: number,
	endSec: number,
): { from: number; to: number } | null {
	let from = -1;
	let to = -1;
	lines.forEach((l, i) => {
		if (l.start >= startSec - 0.25 && l.end <= endSec + 0.25) {
			if (from < 0) from = i;
			to = i;
		}
	});
	return from < 0 ? null : { from, to };
}

export function linesTouching(
	lines: readonly FragmentLine[],
	startSec: number,
	endSec: number,
): { from: number; to: number } | null {
	let from = -1;
	let to = -1;
	lines.forEach((l, i) => {
		if (l.end > startSec && l.start < endSec) {
			if (from < 0) from = i;
			to = i;
		}
	});
	return from < 0 ? null : { from, to };
}

export interface FragmentAnalysis {
	id: string;
	title: string;
	channel?: string;
	durationSec: number;
	trackLang: string;
	measurable: boolean;
	message?: string;
	lines: FragmentLine[];
	lex: FragmentLex;
	picks: Fragment[];
	coverage: number;
	expected: number;
	level: string;
	expectedWords: number;
	prepared?: { whole: true } | { startSec: number; endSec: number };
}

export interface FragmentRange {
	startSec: number;
	endSec: number;
}
