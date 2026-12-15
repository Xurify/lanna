// Azure Speech's pronunciation assessment scores accuracy, fluency and completeness, at phoneme level for Slovak.
// Microsoft returns ProsodyScore (stress and rhythm) for en-US only.

import { foldedWords, wordMatch } from "./speak.ts";
import { getSoundNote } from "./sound-notes.ts";

export type PronEngine = "azure" | "match";

type PronError = "omission" | "insertion" | "mispronunciation";

interface PronPhoneme {
	p: string;
	score: number;
}

export interface PronWord {
	word: string;
	score: number;
	error?: PronError;
	phonemes?: PronPhoneme[];
}

export interface PronScore {
	engine: PronEngine;
	accuracy: number;
	fluency?: number;
	completeness?: number;
	prosody?: number;
	overall: number;
	words: PronWord[];
	heard?: string;
}

export const PRON_CLEAR = 70;
export const PRON_GOOD = 85;

export function pronLabel(overall: number): string {
	if (overall >= PRON_GOOD) return "Clear";
	if (overall >= PRON_CLEAR) return "Mostly clear";
	if (overall >= 50) return "Rough";
	return "Hard to follow";
}

export function isPronScore(v: unknown): v is PronScore {
	if (!v || typeof v !== "object") return false;
	const o = v as Record<string, unknown>;
	return (
		(o.engine === "azure" || o.engine === "match") &&
		typeof o.accuracy === "number" &&
		typeof o.overall === "number" &&
		Array.isArray(o.words) &&
		o.words.every(
			(w) =>
				w &&
				typeof w === "object" &&
				typeof (w as PronWord).word === "string" &&
				typeof (w as PronWord).score === "number",
		)
	);
}

export function passMade(inWindow: boolean, score?: Pick<PronScore, "overall"> | null): boolean {
	return inWindow && (score == null || score.overall >= PRON_CLEAR);
}

export function matchScore(expected: string, heard: string): PronScore {
	const m = wordMatch(expected, heard);
	const missing = new Set(m.missing);
	const seen = new Map<string, number>();
	const words: PronWord[] = expected
		.split(/\s+/)
		.map((w) => w.toLocaleLowerCase("sk-SK").replace(/[^\p{L}\p{N}']+/gu, ""))
		.filter(Boolean)
		.map((word) => {
			const key = foldedWords(word)[0] ?? word;
			const n = (seen.get(key) ?? 0) + 1;
			seen.set(key, n);
			const miss = missing.has(key) && n <= m.missing.filter((x) => x === key).length;
			return miss ? { word, score: 0, error: "omission" as const } : { word, score: 100 };
		});
	const accuracy = Math.round(m.score * 100);
	return { engine: "match", accuracy, completeness: accuracy, overall: accuracy, words, heard };
}

export interface AzureResult {
	RecognitionStatus?: string;
	DisplayText?: string;
	NBest?: Array<{
		Display?: string;
		Lexical?: string;
		PronunciationAssessment?: {
			AccuracyScore?: number;
			FluencyScore?: number;
			CompletenessScore?: number;
			ProsodyScore?: number;
			PronScore?: number;
		};
		Words?: Array<{
			Word?: string;
			PronunciationAssessment?: { AccuracyScore?: number; ErrorType?: string };
			Phonemes?: Array<{ Phoneme?: string; PronunciationAssessment?: { AccuracyScore?: number } }>;
		}>;
	}>;
}

const ERROR: Record<string, PronError | undefined> = {
	Omission: "omission",
	Insertion: "insertion",
	Mispronunciation: "mispronunciation",
};

const clamp = (n: unknown): number =>
	typeof n === "number" && Number.isFinite(n) ? Math.max(0, Math.min(100, Math.round(n))) : 0;

export function parseAzure(result: AzureResult): PronScore | null {
	if (result.RecognitionStatus && result.RecognitionStatus !== "Success") return null;
	const best = result.NBest?.[0];
	if (!best) return null;
	const pa = best.PronunciationAssessment ?? {};
	const words: PronWord[] = (best.Words ?? []).map((w) => {
		const error = ERROR[w.PronunciationAssessment?.ErrorType ?? ""];
		const phonemes = (w.Phonemes ?? [])
			.filter((p) => p.Phoneme)
			.map((p) => ({ p: p.Phoneme!, score: clamp(p.PronunciationAssessment?.AccuracyScore) }));
		return {
			word: (w.Word ?? "").toLocaleLowerCase("sk-SK"),
			score: error === "omission" ? 0 : clamp(w.PronunciationAssessment?.AccuracyScore),
			...(error ? { error } : {}),
			...(phonemes.length ? { phonemes } : {}),
		};
	});
	const accuracy = clamp(pa.AccuracyScore);
	const out: PronScore = {
		engine: "azure",
		accuracy,
		overall: clamp(pa.PronScore ?? pa.AccuracyScore),
		words,
		heard: (best.Display ?? result.DisplayText ?? "").trim(),
	};
	if (typeof pa.FluencyScore === "number") out.fluency = clamp(pa.FluencyScore);
	if (typeof pa.CompletenessScore === "number") out.completeness = clamp(pa.CompletenessScore);
	if (typeof pa.ProsodyScore === "number") out.prosody = clamp(pa.ProsodyScore);
	return out;
}

export interface PronReport {
	lines: number;
	average: number | null;
	sounds: Array<{
		p: string;
		score: number;
		n: number;
		in: string[];
		cue?: string;
		functionalLoad?: "high" | "medium" | "low";
	}>;
	words: Array<{ word: string; score: number; n: number }>;
}

const WEAK_SOUND = 60;
const WEAK_WORD = 60;

export function pronReport(
	scores: readonly PronScore[],
	opts: { sounds?: number; words?: number; languageId?: string } = {},
): PronReport {
	const sounds = new Map<string, { sum: number; n: number; in: Set<string> }>();
	const words = new Map<string, { sum: number; n: number }>();
	let sum = 0;
	for (const s of scores) {
		sum += s.overall;
		for (const w of s.words) {
			if (w.error === "insertion" || !w.word) continue;
			const wo = words.get(w.word) ?? { sum: 0, n: 0 };
			wo.sum += w.score;
			wo.n++;
			words.set(w.word, wo);
			for (const p of w.phonemes ?? []) {
				const so = sounds.get(p.p) ?? { sum: 0, n: 0, in: new Set<string>() };
				so.sum += p.score;
				so.n++;
				if (p.score < WEAK_SOUND) so.in.add(w.word);
				sounds.set(p.p, so);
			}
		}
	}
	return {
		lines: scores.length,
		average: scores.length ? Math.round(sum / scores.length) : null,
		sounds: [...sounds.entries()]
			.map(([p, o]) => {
				const note = getSoundNote(p, opts.languageId);
				return {
					p,
					score: Math.round(o.sum / o.n),
					n: o.n,
					in: [...o.in].slice(0, 3),
					...(note ? { cue: note.how } : {}),
					...(note ? { functionalLoad: note.functionalLoad } : {}),
				};
			})
			.filter((o) => o.n >= 2 && o.score < WEAK_SOUND)
			.sort((a, b) => a.score - b.score || b.n - a.n)
			.slice(0, opts.sounds ?? 5),
		words: [...words.entries()]
			.map(([word, o]) => ({ word, score: Math.round(o.sum / o.n), n: o.n }))
			.filter((o) => o.score < WEAK_WORD)
			.sort((a, b) => a.score - b.score || b.n - a.n)
			.slice(0, opts.words ?? 6),
	};
}
