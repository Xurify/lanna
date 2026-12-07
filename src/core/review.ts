import type { FormSlip } from "./form-slip.ts";
import type { MemoryState, Rating } from "./fsrs.ts";

export interface LexiconExample {
	text?: string;
	sk?: string;
	en: string;
	src: "curated" | "tatoeba" | string;
	tatoebaId?: number;
	cloze?: { answer: string; at: number };
	rejected?: boolean;
}

export interface LexiconEntry {
	slug: string;
	lemma?: string;
	sk?: string;
	en: string;
	cat: "Nouns" | "Verbs" | "Adjectives" | "Adverbs" | "Phrases" | "Places" | string;
	topics?: string[];
	gender?: string;
	register?: string;
	rank?: number;
	pos?: string;
	declension?: { singular: string[]; plural: string[] };
	forms?: string[];
	formTags?: Record<string, string[]>;
	origin?: string;
	examples: LexiconExample[];
	related: string[];
}

export function entryLemma(entry: Pick<LexiconEntry, "lemma" | "sk">): string {
	return entry.lemma ?? entry.sk ?? "";
}

export function exampleText(example: Pick<LexiconExample, "text" | "sk">): string {
	return example.text ?? example.sk ?? "";
}

export type CardState = "new" | "learning" | "review";

export interface ReviewCard {
	id: string;
	slug: string;
	lemma: string;
	gloss: string;
	sentence: string;
	translation: string;
	answer: string;
	at: number;
	state: CardState;
	memory?: MemoryState;
	due: string;
	reps: number;
	lapses: number;
	lastReview?: string;
	createdAt: string;
	suspended?: boolean;
}

export interface ReviewLogEntry {
	cardId: string;
	rating: Rating;
	given: string;
	verdict: "exact" | "accents" | "wrong";
	elapsedDays: number;
	reviewedAt: string;
	knownRemoved?: { slug: string; lemma: string };
	ms?: number;
	hints?: number;
	picked?: boolean;
	words?: number;
	spans?: Span[];
	unit?: string;
	gender?: string;
	slip?: FormSlip;
}

const MAX_BLANK_WORDS = 3;

const SOLID_STABILITY_DAYS = 7;
const STRONG_STABILITY_DAYS = 30;

export interface ReviewSettings {
	newPerDay: number;
	retention: number;
}

export const DEFAULT_REVIEW_SETTINGS: ReviewSettings = { newPerDay: 10, retention: 0.9 };

export function lexiconOrder(a: LexiconEntry, b: LexiconEntry): number {
	const ca = a.origin === "curated" ? 0 : 1;
	const cb = b.origin === "curated" ? 0 : 1;
	if (ca !== cb) return ca - cb;
	const ra = a.rank ?? Number.MAX_SAFE_INTEGER;
	const rb = b.rank ?? Number.MAX_SAFE_INTEGER;
	if (ra !== rb) return ra - rb;
	return a.slug.localeCompare(b.slug);
}

export function pickClozeExample(entry: LexiconEntry): number | undefined {
	let best: number | undefined;
	let bestScore = Infinity;
	entry.examples.forEach((ex, i) => {
		if (!ex.cloze || ex.rejected) return;
		const words = exampleText(ex).split(/\s+/).length;
		if (words < 2 || words > 16) return;
		const score = (ex.src === "curated" ? 0 : 100) + Math.abs(words - 7);
		if (score < bestScore) {
			bestScore = score;
			best = i;
		}
	});
	return best;
}

export function mintCard(entry: LexiconEntry, exampleIndex: number, now: Date): ReviewCard | undefined {
	const ex = entry.examples[exampleIndex];
	if (!ex?.cloze) return undefined;
	return {
		id: `${entry.slug}#${exampleIndex}`,
		slug: entry.slug,
		lemma: entryLemma(entry),
		gloss: entry.en,
		sentence: exampleText(ex),
		translation: ex.en,
		answer: ex.cloze.answer,
		at: ex.cloze.at,
		state: "new",
		due: now.toISOString(),
		reps: 0,
		lapses: 0,
		createdAt: now.toISOString(),
	};
}

export function clozeParts(card: Pick<ReviewCard, "sentence" | "answer" | "at">): { before: string; after: string } {
	return { before: card.sentence.slice(0, card.at), after: card.sentence.slice(card.at + card.answer.length) };
}

export type Span = [number, number];

export interface Blank {
	pieces: string[];
	gaps: string[];
	spans: Span[];
	answer: string;
	words: number;
	target: number;
}

const WORD = /[\p{L}\p{N}]+(?:[-'’][\p{L}\p{N}]+)*/gu;
const HAS_LETTER = /\p{L}/u;

export function blankSizeFor(card: Pick<ReviewCard, "state" | "memory" | "sentence">): number {
	if (card.state !== "review") return 1;
	const stability = card.memory?.stability ?? 0;
	const byMemory = stability >= STRONG_STABILITY_DAYS ? 3 : stability >= SOLID_STABILITY_DAYS ? 2 : 1;
	const letterWords = [...card.sentence.matchAll(WORD)].filter((m) => HAS_LETTER.test(m[0])).length;
	return Math.min(byMemory, Math.max(1, Math.floor(letterWords / 3)), MAX_BLANK_WORDS);
}

export type WordStrength = (word: string) => number | undefined;

export const ASSUMED_KNOWN = 1000;

function nextSeed(seed: number): number {
	const s = Math.imul(seed ^ (seed >>> 15), 2246822507) >>> 0;
	return Math.imul(s ^ (s >>> 13), 3266489909) >>> 0;
}

export function blankFromSpans(sentence: string, spans: Span[], target: number): Blank {
	const pieces = [sentence.slice(0, spans[0]?.[0] ?? sentence.length)];
	const gaps: string[] = [];
	spans.forEach(([from, to], i) => {
		gaps.push(sentence.slice(from, to));
		pieces.push(sentence.slice(to, spans[i + 1]?.[0] ?? sentence.length));
	});
	return { pieces, gaps, spans, answer: gaps.join(" "), words: gaps.length, target };
}

export function wordsOf(text: string): string[] {
	return [...text.matchAll(WORD)].map((m) => m[0].toLocaleLowerCase());
}

export function splitOnWords(text: string, hidden: ReadonlySet<string>): Array<{ text: string; hidden: boolean }> {
	const parts: Array<{ text: string; hidden: boolean }> = [];
	let last = 0;
	for (const m of text.matchAll(WORD)) {
		if (!hidden.has(m[0].toLocaleLowerCase())) continue;
		if (m.index > last) parts.push({ text: text.slice(last, m.index), hidden: false });
		parts.push({ text: m[0], hidden: true });
		last = m.index + m[0].length;
	}
	if (last < text.length) parts.push({ text: text.slice(last), hidden: false });
	return parts;
}

export function blankAround(
	card: Pick<ReviewCard, "sentence" | "answer" | "at">,
	words: number,
	seed = 0,
	strengthOf: WordStrength = () => undefined,
): Blank {
	const own: Span = [card.at, card.at + card.answer.length];
	let s = seed;
	const others = [...card.sentence.matchAll(WORD)]
		.filter((m) => HAS_LETTER.test(m[0]))
		.map((m) => ({ span: [m.index, m.index + m[0].length] as Span, strength: strengthOf(m[0]) }))
		.filter(
			({ span: [from, to], strength }) =>
				(to <= own[0] || from >= own[1]) && strength !== undefined && strength >= SOLID_STABILITY_DAYS,
		)
		.map(({ span, strength }) => {
			s = nextSeed(s);
			return { span, order: strength! * (1 + (s % 1000) / 1000) };
		})
		.sort((a, b) => a.order - b.order);
	const spans: Span[] = [own, ...others.slice(0, Math.max(0, Math.min(words, MAX_BLANK_WORDS) - 1)).map((o) => o.span)];
	spans.sort((a, b) => a[0] - b[0]);
	return blankFromSpans(card.sentence, spans, spans.indexOf(own));
}

export function blankAtSpans(
	card: Pick<ReviewCard, "sentence" | "answer" | "at">,
	spans: readonly Span[] | undefined,
): Blank | undefined {
	if (!spans || spans.length === 0 || spans.length > MAX_BLANK_WORDS) return undefined;
	const wordAt = new Map([...card.sentence.matchAll(WORD)].map((m) => [m.index, m.index + m[0].length]));
	const whole = spans.every(
		([from, to], i) => Number.isInteger(from) && wordAt.get(from) === to && (i === 0 || spans[i - 1]![1] <= from),
	);
	const target = spans.findIndex(([from, to]) => from === card.at && to === card.at + card.answer.length);
	return whole && target >= 0 ? blankFromSpans(card.sentence, [...spans], target) : undefined;
}

export function targetWordOf(blank: Pick<Blank, "words" | "target">, given: string): string {
	if (blank.words <= 1) return given;
	const typed = given.trim().split(/\s+/);
	return typed.length === blank.words ? typed[blank.target]! : given;
}

export function applyGapInput(
	current: readonly string[],
	gapCount: number,
	index: number,
	value: string,
): { fields: string[]; advanceTo: number | null } {
	const next = Array.from({ length: gapCount }, (_, k) => current[k] ?? "");
	if (gapCount <= 1 || !/\s/.test(value)) {
		next[index] = value;
		return { fields: next, advanceTo: null };
	}
	const trimmedStart = value.replace(/^\s+/, "");
	const [head = "", ...rest] = trimmedStart.split(/\s+/);
	const spill = index < gapCount - 1 && head.length > 0 && rest.length > 0;
	next[index] = spill ? head : trimmedStart;
	if (spill && rest.join(" ")) next[index + 1] = rest.join(" ");
	return { fields: next, advanceTo: spill ? index + 1 : null };
}

export function dayKey(d: Date, timeZoneOffsetMinutes = d.getTimezoneOffset()): string {
	return new Date(d.getTime() - timeZoneOffsetMinutes * 60_000).toISOString().slice(0, 10);
}

export interface ReviewHelp {
	hints?: number;
	picked?: boolean;
}

function ratingCap(help?: ReviewHelp): Rating {
	if ((help?.hints ?? 0) >= 2) return 2;
	if ((help?.hints ?? 0) >= 1 || help?.picked) return 3;
	return 4;
}

export function ratingCeiling(verdict: "exact" | "accents" | "wrong", help?: ReviewHelp): Rating {
	return verdict === "wrong" ? 1 : ratingCap(help);
}

export function ratingFor(verdict: "exact" | "accents" | "wrong", ms?: number, help?: ReviewHelp): Rating {
	if (verdict === "wrong") return 1;
	const cap = ratingCap(help);
	if (verdict === "accents") return Math.min(2, cap) as Rating;
	if (ms !== undefined && ms < 4000) return Math.min(4, cap) as Rating;
	return Math.min(3, cap) as Rating;
}
export function dueCards(cards: ReviewCard[], now: Date): ReviewCard[] {
	const t = now.getTime();
	return cards
		.filter((c) => !c.suspended && c.state !== "new" && Date.parse(c.due) <= t)
		.sort((a, b) => (a.state === b.state ? Date.parse(a.due) - Date.parse(b.due) : a.state === "learning" ? -1 : 1));
}
