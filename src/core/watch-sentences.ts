import { checkText } from "./language-check.ts";
import type { VideoRecord } from "./watch.ts";

export const SENTENCE_TARGETS = 3;
export const SENTENCE_XP = 5;
export const SENTENCE_MAX_CHARS = 300;

export interface SentenceTarget {
	lemma: string;
	slug?: string;
	gloss: string;
	line: string;
	at: number;
}

export interface SentenceCheckEntry {
	videoId: string;
	lemma: string;
	sentence: string;
	ok: boolean;
	corrected: string;
	why: string;
	model: string;
	at: string;
}

export function sentenceTargets(
	video: VideoRecord,
	tapped: readonly string[] = [],
	max = SENTENCE_TARGETS,
): SentenceTarget[] {
	if (video.source.trackLang !== video.lang) return [];
	const out: SentenceTarget[] = [];
	const seen = new Set<string>();
	const add = (t: SentenceTarget): void => {
		const key = t.slug ?? t.lemma.toLocaleLowerCase("sk-SK");
		if (out.length >= max || seen.has(key)) return;
		seen.add(key);
		out.push(t);
	};
	for (const seg of video.segments) {
		for (const tok of seg.tokens) {
			if (tok.word && tok.slug && tapped.includes(tok.slug))
				add({ lemma: tok.lemma ?? tok.text, slug: tok.slug, gloss: tok.gloss ?? "", line: seg.sk, at: seg.i });
		}
	}
	for (const w of video.preTeach)
		add({ lemma: w.lemma, ...(w.slug ? { slug: w.slug } : {}), gloss: w.gloss, line: w.example, at: w.at });
	return out;
}

export function usesLemma(words: readonly string[], lemma: string): boolean {
	const l = lemma.normalize("NFC").toLocaleLowerCase("sk-SK");
	if (/\s/.test(l)) return true;
	const stem = l.slice(0, Math.max(3, l.length - 1));
	return words.some((w) => w.toLocaleLowerCase("sk-SK").startsWith(stem));
}

export function sentenceProblems(sentence: string, lemma: string, language = "slovak"): string[] {
	const text = sentence.normalize("NFC").trim();
	const words = text.match(/[\p{L}]+/gu) ?? [];
	if (words.length < 2) return ["Write a whole sentence, not only the word."];
	if (!usesLemma(words, lemma)) return [`Use "${lemma}" in the sentence, in any form.`];
	return (checkText(language, text)?.issues ?? []).map((i) => i.why);
}

interface SentenceVerdict {
	ok: boolean;
	corrected: string;
	why: string;
}

export function parseVerdict(text: string, sentence: string): SentenceVerdict | null {
	const start = text.indexOf("{");
	const end = text.lastIndexOf("}");
	if (start < 0 || end <= start) return null;
	let raw: unknown;
	try {
		raw = JSON.parse(text.slice(start, end + 1));
	} catch {
		return null;
	}
	if (!raw || typeof raw !== "object") return null;
	const o = raw as { ok?: unknown; corrected?: unknown; why?: unknown };
	if (typeof o.ok !== "boolean" || typeof o.why !== "string" || !o.why.trim()) return null;
	const corrected = typeof o.corrected === "string" && o.corrected.trim() ? o.corrected.trim() : sentence;
	return { ok: o.ok, corrected, why: o.why.trim() };
}
