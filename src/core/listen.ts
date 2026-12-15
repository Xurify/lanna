// Comprehension rises in a straight line with the share of words known (Schmitt, Jiang & Grabe 2011).
// About 95% known is comfortable for listening (van Zeeland & Schmitt 2013); 98% for unassisted reading (Hu & Nation 2000).
// Input alone leaves accuracy gaps (Swain 1985).

import { entryLemma, exampleText, type LexiconEntry } from "./review.ts";
import { rng, shuffle } from "./lesson.ts";
import { grammarWord, tokenize } from "./reading.ts";
import { compareAnswer, type AnswerVerdict } from "./language.ts";

export interface StretchWord {
	text: string;
	lemma: string;
	gloss: string;
	slug?: string;
	rank?: number;
}

export interface ListenItem {
	id: string;
	slug: string;
	lemma: string;
	gloss: string;
	sentence: string;
	translation: string;
	options: string[];
	stretch: StretchWord[];
	coverage: number;
	words: number;
	source?: { kind: "watch"; title: string } | { kind: "sheet"; title: string; note?: string };
}

export interface ListenPlan {
	items: ListenItem[];
	known: number;
	coverage: number;
}

export function sessionCoverage(items: readonly Pick<ListenItem, "words" | "stretch">[]): number {
	const words = items.reduce((n, i) => n + i.words, 0);
	if (words === 0) return 1;
	return (words - items.reduce((n, i) => n + i.stretch.length, 0)) / words;
}

export const LISTEN_COUNT = 10;
export const LISTEN_MINUTES = 4;
export const LISTEN_FLOOR = 0.93;
const STRETCH_SHARE = 0.5;
const MIN_WORDS = 4;
const MAX_WORDS = 12;
const STRETCH_MIN_WORDS = 6;
export const STRETCH_MAX = 1;

export const LISTEN_XP = 4;
const LISTEN_BONUS = 10;

export type ListenAnswer = "pick" | "type";
export type ListenVerdict = AnswerVerdict;

export function listenXp(correct: number, total: number, almost = 0): number {
	return correct * LISTEN_XP + almost * Math.ceil(LISTEN_XP / 2) + (total > 0 ? LISTEN_BONUS : 0);
}

export function understood(reps: readonly { verdict: ListenVerdict; peeked?: boolean }[]): number {
	return reps.filter((r) => r.verdict === "exact" && !r.peeked).length;
}

export function almostCount(reps: readonly { verdict: ListenVerdict; peeked?: boolean }[]): number {
	return reps.filter((r) => r.verdict === "accents" && !r.peeked).length;
}

const bareWords = (s: string) =>
	s
		.normalize("NFC")
		.replace(/[^\p{L}\p{N}]+/gu, " ")
		.trim();

export function judgeTyped(given: string, sentence: string, tag = "sk-SK"): ListenVerdict {
	return compareAnswer(bareWords(sentence), bareWords(given), tag);
}

export const PEEK_AFTER_REPLAYS = 1;

export interface ListenLookup {
	resolve: (form: string) => LexiconEntry | undefined;
	known: ReadonlySet<string>;
	names?: ReadonlySet<string>;
}

interface Judged {
	coverage: number;
	words: number;
	stretch: StretchWord[];
	hardest: number;
}

const lower = (s: string) => s.toLocaleLowerCase("sk-SK");
const UNRANKED = 2000;

export function judgeSentence(sentence: string, lookup: ListenLookup): Judged {
	let words = 0;
	let known = 0;
	let hardest = 0;
	const stretch: StretchWord[] = [];
	let first = true;
	for (const t of tokenize(sentence)) {
		if (!t.word) continue;
		if (/^\p{N}+$/u.test(t.text)) continue;
		words++;
		const capital = t.text.charAt(0) !== lower(t.text).charAt(0);
		const entry = lookup.resolve(t.text);
		const isName = capital && !first && (!entry || lookup.names?.has(lower(t.text)) === true);
		first = false;
		if (isName) {
			known++;
			continue;
		}
		if (entry && lookup.known.has(entry.slug)) {
			known++;
			hardest = Math.max(hardest, entry.rank ?? UNRANKED);
			continue;
		}
		if (!entry && grammarWord(t.text)) {
			known++;
			continue;
		}
		stretch.push(
			entry
				? {
						text: t.text,
						lemma: entryLemma(entry),
						gloss: entry.en,
						slug: entry.slug,
						...(entry.rank !== undefined ? { rank: entry.rank } : {}),
					}
				: { text: t.text, lemma: t.text, gloss: "" },
		);
	}
	return { coverage: words === 0 ? 1 : known / words, words, stretch, hardest };
}

export function meaningOptions(translation: string, pool: readonly string[], rand: () => number, count = 3): string[] {
	const own = translation.trim();
	const others = [...new Set(pool.map((p) => p.trim()).filter((p) => p && p.toLowerCase() !== own.toLowerCase()))];
	const byLength = shuffle(others, rand)
		.sort((a, b) => Math.abs(a.length - own.length) - Math.abs(b.length - own.length))
		.slice(0, Math.max(6, count * 2));
	const picked = shuffle(byLength, rand).slice(0, count - 1);
	return shuffle([own, ...picked], rand);
}

interface PickOptions {
	seed: number;
	count?: number;
	recent?: ReadonlySet<string>;
	scan?: number;
}

export function pickListen(entries: readonly LexiconEntry[], lookup: ListenLookup, opts: PickOptions): ListenItem[] {
	const rand = rng(opts.seed);
	const rawCount = opts.count ?? LISTEN_COUNT;
	const count = Math.max(3, Math.min(20, Math.round(rawCount)));
	const scan = opts.scan ?? 6000;
	const wantStretch = Math.round(count * STRETCH_SHARE);
	type Found = { entry: LexiconEntry; index: number; judged: Judged };
	const stretch: Found[] = [];
	const full: Found[] = [];
	const usedSlug = new Set<string>();
	const usedText = new Set<string>();
	const enough = () => stretch.length >= count * 3 && full.length >= count * 2;
	const order = shuffle(
		entries.filter((e) => e.examples.some((x) => x.en)),
		rand,
	);
	let looked = 0;
	outer: for (const entry of order) {
		if (usedSlug.has(entry.slug)) continue;
		const idx = shuffle(
			entry.examples.flatMap((x, i) => (x.rejected ? [] : [i])),
			rand,
		);
		for (const i of idx) {
			const ex = entry.examples[i]!;
			if (!ex.en) continue;
			const id = `${entry.slug}#${i}`;
			if (opts.recent?.has(id)) continue;
			looked++;
			if (looked > scan) break outer;
			const n = exampleText(ex).split(/\s+/).length;
			if (n < MIN_WORDS || n > MAX_WORDS) continue;
			const text = exampleText(ex)
				.toLocaleLowerCase("sk-SK")
				.replace(/[^\p{L}\p{N}]+/gu, " ")
				.trim();
			if (usedText.has(text)) continue;
			const judged = judgeSentence(exampleText(ex), lookup);
			if (judged.words < MIN_WORDS) continue;
			const found = { entry, index: i, judged };
			if (judged.stretch.length === 0) {
				if (full.length >= count * 2) continue;
				full.push(found);
			} else if (
				judged.stretch.length <= STRETCH_MAX &&
				judged.words >= STRETCH_MIN_WORDS &&
				judged.stretch.every((w) => w.gloss)
			) {
				if (stretch.length >= count * 3) continue;
				stretch.push(found);
			} else continue;
			usedSlug.add(entry.slug);
			usedText.add(text);
			break;
		}
		if (enough()) break;
	}
	stretch.sort(
		(a, b) =>
			(a.judged.stretch[0]!.rank ?? 1e9) - (b.judged.stretch[0]!.rank ?? 1e9) || a.judged.hardest - b.judged.hardest,
	);
	full.sort((a, b) => a.judged.hardest - b.judged.hardest || a.judged.words - b.judged.words);
	let take = Math.min(wantStretch, stretch.length);
	let chosen: Found[] = [];
	for (;;) {
		chosen = [...stretch.slice(0, take), ...full.slice(0, count - take)];
		for (const extra of stretch.slice(take)) {
			if (chosen.length >= count) break;
			chosen.push(extra);
		}
		if (
			take === 0 ||
			sessionCoverage(chosen.map((f) => ({ words: f.judged.words, stretch: f.judged.stretch }))) >= LISTEN_FLOOR ||
			full.length <= count - take
		)
			break;
		take--;
	}
	const pool = [...stretch, ...full].map((f) => f.entry.examples[f.index]!.en);
	return shuffle(chosen, rand)
		.slice(0, count)
		.map((f) => {
			const ex = f.entry.examples[f.index]!;
			return {
				id: `${f.entry.slug}#${f.index}`,
				slug: f.entry.slug,
				lemma: entryLemma(f.entry),
				gloss: f.entry.en,
				sentence: exampleText(ex),
				translation: ex.en,
				options: meaningOptions(ex.en, pool, rand),
				stretch: f.judged.stretch,
				coverage: Math.round(f.judged.coverage * 1000) / 1000,
				words: f.judged.words,
			};
		});
}
