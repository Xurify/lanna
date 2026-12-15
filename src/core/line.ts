import { exampleText, type LexiconEntry } from "./review.ts";
import { rng, shuffle } from "./lesson.ts";
import { judgeSentence, type ListenLookup } from "./listen.ts";
import { alignWords, listenWords, sentenceWordSpans } from "./listen-analysis.ts";

export const LINE_MIN_WORDS = 5;
export const LINE_MAX_WORDS = 12;
export const LINE_NEW_MIN = 1;
export const LINE_NEW_MAX = 2;
export const LINE_REPEAT_DAYS = 14;

export interface LineWord {
	text: string;
	gloss: string;
}

export interface LineItem {
	id: string;
	slug: string;
	sentence: string;
	translation: string;
	words: number;
	newWords: LineWord[];
}

export interface LineRecord {
	day: string;
	phase: "morning" | "evening";
	itemId: string;
	sentence: string;
	translation: string;
	newWords: LineWord[];
	typed: string;
	words: number;
	caught: number;
	plays: number;
	activeMs?: number;
	at: string;
}

export type LineHearing = LineHearingSummary;

export interface LineDay {
	day: string;
	morning: LineHearing | null;
	evening: LineHearing | null;
}

export interface LineState {
	day: string;
	item: { id: string; sentence: string; translation: string; words: number; newWords: LineWord[] } | null;
	morning: LineRecord | null;
	evening: LineRecord | null;
	eveningOpen: boolean;
	history: LineDay[];
}

export function lineSeed(language: string, day: string): number {
	let h = 2166136261;
	for (const ch of `${language}|${day}`) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
	return h >>> 0;
}

export function pickLine(
	entries: readonly LexiconEntry[],
	lookup: ListenLookup,
	opts: { seed: number; recent?: ReadonlySet<string>; scan?: number },
): LineItem | null {
	const rand = rng(opts.seed);
	const scan = opts.scan ?? 4000;
	const order = shuffle(
		entries.filter((e) => e.examples.some((x) => x.en)),
		rand,
	);
	let looked = 0;
	for (const entry of order) {
		const indexes = shuffle(
			entry.examples.flatMap((x, i) => (x.en && !x.rejected ? [i] : [])),
			rand,
		);
		for (const i of indexes) {
			const id = `${entry.slug}#${i}`;
			if (opts.recent?.has(id)) continue;
			if (++looked > scan) return null;
			const ex = entry.examples[i]!;
			const sentence = exampleText(ex);
			const judged = judgeSentence(sentence, lookup);
			if (judged.words < LINE_MIN_WORDS || judged.words > LINE_MAX_WORDS) continue;
			if (judged.stretch.length < LINE_NEW_MIN || judged.stretch.length > LINE_NEW_MAX) continue;
			if (!judged.stretch.every((w) => w.gloss)) continue;
			return {
				id,
				slug: entry.slug,
				sentence,
				translation: ex.en!,
				words: judged.words,
				newWords: judged.stretch.map((w) => ({ text: w.text, gloss: w.gloss })),
			};
		}
	}
	return null;
}

export interface LineMark {
	word: string;
	caught: boolean;
	almost: boolean;
	given?: string;
}

export interface LineScore {
	words: number;
	caught: number;
	marks: LineMark[];
}

const unaccented = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "");

export function scoreLine(sentence: string, typed: string): LineScore {
	const target = listenWords(sentence);
	const typedSpans = sentenceWordSpans(typed);
	const marks: LineMark[] = [];
	let at = 0;
	for (const op of alignWords(
		target,
		typedSpans.map((s) => s.word),
	)) {
		if (op.op === "match") marks.push({ word: op.target!, caught: true, almost: false });
		else if (op.op === "sub")
			marks.push({
				word: op.target!,
				caught: false,
				almost: unaccented(op.target!) === unaccented(op.given!),
				given: typedSpans[at]!.text,
			});
		else if (op.op === "del") marks.push({ word: op.target!, caught: false, almost: false });
		if (op.op !== "del") at++;
	}
	return { words: target.length, caught: marks.filter((m) => m.caught).length, marks };
}

export function repeatWindowStart(day: string): string {
	const d = new Date(`${day}T00:00:00Z`);
	d.setUTCDate(d.getUTCDate() - (LINE_REPEAT_DAYS - 1));
	return d.toISOString().slice(0, 10);
}

interface LineHearingSummary {
	caught: number;
	words: number;
}

interface LineCardInput {
	hasLine: boolean;
	morning: LineHearingSummary | null;
	evening: LineHearingSummary | null;
	eveningOpen: boolean;
}

type LineRowTone = "idle" | "open" | "done" | "none";

interface LineRow {
	line: string;
	pill: string;
	tone: LineRowTone;
}

export function lineRow(input: LineCardInput): LineRow {
	if (!input.hasLine)
		return { line: "The dictionary has no sentence that fits yet.", pill: "No line today", tone: "none" };
	const m = input.morning;
	if (!m)
		return { line: "One sentence, no text. Listen, then type what you caught.", pill: "Not heard yet", tone: "idle" };
	const first = `First hearing ${m.caught} of ${m.words} words`;
	if (input.evening) {
		const e = input.evening;
		return { line: `${first}, second hearing ${e.caught} of ${e.words}.`, pill: "Both heard", tone: "done" };
	}
	if (input.eveningOpen)
		return { line: `${first}. Hear it again, now that you have practiced.`, pill: "Hear it again", tone: "open" };
	return { line: `${first}. It comes back once you have practiced today.`, pill: "Back later", tone: "idle" };
}
