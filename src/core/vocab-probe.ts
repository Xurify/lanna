// The yes/no vocabulary-size test follows the X_Lex and Eurocentres tradition (Meara & Milton 2003; Milton 2009).

interface VocabBand {
	id: string;
	from: number;
	to: number;
}

export const VOCAB_BANDS: readonly VocabBand[] = [
	{ id: "b500", from: 0, to: 500 },
	{ id: "b1000", from: 500, to: 1000 },
	{ id: "b2000", from: 1000, to: 2000 },
	{ id: "b3500", from: 2000, to: 3500 },
	{ id: "b5000", from: 3500, to: 5000 },
];

export const WORDS_PER_BAND = 8;
export const PSEUDO_WORDS = 8;

export interface VocabItem {
	id: string;
	word: string;
	band: string | null;
}

export interface VocabAnswer {
	id: string;
	yes: boolean;
}

export interface VocabBandScore extends VocabBand {
	n: number;
	hits: number;
	share: number;
}

export interface VocabEstimate {
	size: number;
	bands: VocabBandScore[];
	pseudo: number;
	falseAlarms: number;
	falseAlarmRate: number;
	reliable: boolean;
}

export function scoreVocab(items: readonly VocabItem[], answers: readonly VocabAnswer[]): VocabEstimate {
	const yes = new Set(answers.filter((a) => a.yes).map((a) => a.id));
	const pseudo = items.filter((i) => i.band === null);
	const falseAlarms = pseudo.filter((i) => yes.has(i.id)).length;
	const f = pseudo.length ? falseAlarms / pseudo.length : 0;
	const bands: VocabBandScore[] = VOCAB_BANDS.map((b) => {
		const mine = items.filter((i) => i.band === b.id);
		const hits = mine.filter((i) => yes.has(i.id)).length;
		const h = mine.length ? hits / mine.length : 0;
		const share = f >= 1 ? 0 : Math.max(0, (h - f) / (1 - f));
		return { ...b, n: mine.length, hits, share };
	});
	const raw = bands.reduce((n, b) => n + (b.to - b.from) * b.share, 0);
	return {
		size: Math.round(raw / 50) * 50,
		bands,
		pseudo: pseudo.length,
		falseAlarms,
		falseAlarmRate: f,
		reliable: f < 0.5,
	};
}

const VOWELS = "aáäeéiíoóuúyý";

export function makePseudowords(
	words: readonly string[],
	count: number,
	rand: () => number,
	isReal: (w: string) => boolean,
): string[] {
	const pool = words.filter((w) => /^[a-záäčďéíĺľňóôŕšťúýž]{4,9}$/u.test(w));
	const out: string[] = [];
	const seen = new Set<string>();
	const cut = (w: string, after: number) => {
		let first = -1;
		for (let i = 0; i < w.length; i++)
			if (VOWELS.includes(w[i]!)) {
				first = i;
				break;
			}
		if (first < 0) return -1;
		const lo = Math.max(2, first + 1);
		const hi = w.length - 2;
		if (lo > hi) return -1;
		return lo + Math.floor(after * (hi - lo + 1));
	};
	for (let tries = 0; tries < count * 60 && out.length < count && pool.length >= 2; tries++) {
		const a = pool[Math.floor(rand() * pool.length)]!;
		const b = pool[Math.floor(rand() * pool.length)]!;
		if (a === b) continue;
		const i = cut(a, rand());
		const j = cut(b, rand());
		if (i < 0 || j < 0) continue;
		const w = a.slice(0, i) + b.slice(j);
		if (w.length < 4 || w.length > 10 || seen.has(w) || isReal(w)) continue;
		if (/[^aáäeéiíoóuúyý]{4}/u.test(w) || /[aáäeéiíoóuúyý]{2}/u.test(w)) continue;
		seen.add(w);
		out.push(w);
	}
	return out;
}
