import { fastLower, type Lexicon } from "../agent/lexicon.ts";
import { processWide } from "../core/process-wide.ts";
import { foldDiacritics } from "../core/language.ts";
import { activeLanguage } from "./active-language.ts";
import { grammarWord, tokenize, type StoryToken } from "../core/reading.ts";
import { type LexiconEntry } from "../core/review.ts";
import { type VideoSegment } from "../core/watch.ts";
import { resolveWord, STORY_NAMES, type KnownWords } from "./reading.ts";

const DIGITS_ONLY_RE = /^\p{N}+$/u;
const LEADING_DIGIT_RE = /^\p{N}/u;

interface ResolvedWordMeta {
	slug?: string;
	lemma?: string;
	gloss?: string;
	cat?: string;
	gender?: string;
	fresh?: true;
	assumed?: true;
}

interface GlossCacheBucket {
	met: ReadonlySet<string>;
	langTag: string;
	entries: Map<string, ResolvedWordMeta>;
}

const glossWordCache = processWide(
	"watch.glossWordCache",
	() => new WeakMap<Lexicon, WeakMap<Set<string>, GlossCacheBucket>>(),
);

function pickExactFormEntry(list: readonly LexiconEntry[] | undefined, known: Set<string>): LexiconEntry | undefined {
	if (!list || list.length === 0) return undefined;
	if (list.length === 1) return list[0];
	let best = list[0]!;
	let bestKnown = known.has(best.slug) ? 1 : 0;
	let bestRank = best.rank ?? 1e9;
	for (let index = 1; index < list.length; index += 1) {
		const candidate = list[index]!;
		const candidateKnown = known.has(candidate.slug) ? 1 : 0;
		const candidateRank = candidate.rank ?? 1e9;
		if (candidateKnown > bestKnown || (candidateKnown === bestKnown && candidateRank < bestRank)) {
			best = candidate;
			bestKnown = candidateKnown;
			bestRank = candidateRank;
		}
	}
	return best;
}

function wordMetaResolver(
	lexicon: Lexicon | null,
	known: KnownWords,
	langTag: string,
): (lower: string, isName: boolean) => ResolvedWordMeta {
	let cache: Map<string, ResolvedWordMeta>;
	if (lexicon) {
		let byKnown = glossWordCache.get(lexicon);
		if (!byKnown) {
			byKnown = new WeakMap();
			glossWordCache.set(lexicon, byKnown);
		}
		const bucket = byKnown.get(known.expected);
		if (bucket && bucket.met === known.met && bucket.langTag === langTag) {
			cache = bucket.entries;
		} else {
			cache = new Map();
			byKnown.set(known.expected, { met: known.met, langTag, entries: cache });
		}
	} else {
		cache = new Map();
	}

	const byForm = lexicon?.byForm;
	return (lower: string, isName: boolean): ResolvedWordMeta => {
		const cacheKey = isName ? `${lower}\0N` : lower;
		const hit = cache.get(cacheKey);
		if (hit) return hit;

		const exactList = byForm?.get(lower);
		const exactEntry = exactList?.length ? pickExactFormEntry(exactList, known.expected) : undefined;
		const resolved =
			exactEntry ?? (lexicon ? resolveWord(lexicon, lower, known.expected, { stem: !isName }) : undefined);
		const grammar = grammarWord(lower);
		const entry = grammar && !exactEntry ? undefined : resolved;

		let meta: ResolvedWordMeta;
		if (entry) {
			meta = {
				slug: entry.slug,
				lemma: entry.sk,
				gloss: entry.en,
				cat: entry.cat,
				...(entry.gender ? { gender: entry.gender } : {}),
			};
			if (!known.expected.has(entry.slug) && !grammar) meta.fresh = true;
			else if (!grammar && entry.cat !== "Places" && !known.met.has(entry.slug)) meta.assumed = true;
		} else if (grammar) {
			meta = { lemma: grammar.lemma, gloss: grammar.gloss, cat: "Grammar" };
		} else {
			meta = isName ? {} : { fresh: true };
		}
		cache.set(cacheKey, meta);
		return meta;
	};
}

function collectLineTokensAndNames(
	lines: readonly { sk: string }[],
	lexicon: Lexicon | null,
	langTag: string,
): { tokenized: Array<ReturnType<typeof tokenize>>; names: Set<string> } {
	const names = new Set(STORY_NAMES);
	const byForm = lexicon?.byForm;
	const tokenized: Array<ReturnType<typeof tokenize>> = new Array(lines.length);
	for (let lineIndex = 0; lineIndex < lines.length; lineIndex += 1) {
		const tokens = tokenize(lines[lineIndex]!.sk);
		tokenized[lineIndex] = tokens;
		let first = true;
		for (let tokenIndex = 0; tokenIndex < tokens.length; tokenIndex += 1) {
			const token = tokens[tokenIndex]!;
			if (!token.word) continue;
			const firstChar = token.text.charAt(0);
			if (!first && firstChar !== fastLower(firstChar, langTag) && !LEADING_DIGIT_RE.test(token.text)) {
				const lower = fastLower(token.text, langTag);
				if (!byForm?.get(lower)?.length) names.add(foldDiacritics(lower));
			}
			first = false;
		}
	}
	return { tokenized, names };
}

export function glossSegments(
	lines: readonly { start: number; end: number; sk: string }[],
	en: readonly string[],
	lexicon: Lexicon | null,
	known: KnownWords,
): VideoSegment[] {
	const langTag = activeLanguage().tag;
	const { tokenized, names } = collectLineTokensAndNames(lines, lexicon, langTag);
	const resolveMeta = wordMetaResolver(lexicon, known, langTag);
	const segments: VideoSegment[] = new Array(lines.length);

	for (let lineIndex = 0; lineIndex < lines.length; lineIndex += 1) {
		const line = lines[lineIndex]!;
		const rawTokens = tokenized[lineIndex]!;
		const outTokens: StoryToken[] = new Array(rawTokens.length);
		let seenWord = false;
		for (let tokenIndex = 0; tokenIndex < rawTokens.length; tokenIndex += 1) {
			const rawToken = rawTokens[tokenIndex]!;
			if (!rawToken.word) {
				outTokens[tokenIndex] = { text: rawToken.text, word: false };
				continue;
			}
			const first = !seenWord;
			seenWord = true;
			if (DIGITS_ONLY_RE.test(rawToken.text)) {
				outTokens[tokenIndex] = { text: rawToken.text, word: true };
				continue;
			}
			const firstChar = rawToken.text.charAt(0);
			const capital = firstChar !== fastLower(firstChar, langTag);
			const lower = fastLower(rawToken.text, langTag);
			const isName = capital && (!first || names.has(foldDiacritics(lower)));
			const meta = resolveMeta(lower, isName);
			const token: StoryToken = { text: rawToken.text, word: true };
			if (meta.slug) token.slug = meta.slug;
			if (meta.lemma) token.lemma = meta.lemma;
			if (meta.gloss) token.gloss = meta.gloss;
			if (meta.cat) token.cat = meta.cat;
			if (meta.gender) token.gender = meta.gender;
			if (meta.fresh) token.fresh = true;
			if (meta.assumed) token.assumed = true;
			outTokens[tokenIndex] = token;
		}
		segments[lineIndex] = {
			i: lineIndex,
			start: line.start,
			end: line.end,
			sk: line.sk,
			en: en[lineIndex] ?? "",
			tokens: outTokens,
		};
	}
	return segments;
}

export function measureSegmentStats(
	segments: readonly { tokens: readonly StoryToken[] }[],
	langTag: string = activeLanguage().tag,
): { coverage: number; expected: number; wordCount: number; unknownCount: number } {
	let wordCount = 0;
	let knownCount = 0;
	let expectedCount = 0;
	const unknown = new Set<string>();
	for (const segment of segments) {
		for (const token of segment.tokens) {
			if (!token.word) continue;
			wordCount += 1;
			if (!token.fresh) {
				expectedCount += 1;
				if (!token.assumed) knownCount += 1;
			}
			if (token.fresh || token.assumed) {
				unknown.add(token.slug ?? fastLower(token.text, langTag));
			}
		}
	}
	return {
		coverage: Math.round((wordCount === 0 ? 1 : knownCount / wordCount) * 1000) / 1000,
		expected: Math.round((wordCount === 0 ? 1 : expectedCount / wordCount) * 1000) / 1000,
		wordCount,
		unknownCount: unknown.size,
	};
}

export function measurePlainLines(
	lines: readonly string[],
	lexicon: Lexicon | null,
	known: KnownWords,
): { coverage: number; expected: number; wordCount: number; unknownCount: number } {
	const langTag = activeLanguage().tag;
	const { tokenized, names } = collectLineTokensAndNames(
		lines.map((sk) => ({ sk })),
		lexicon,
		langTag,
	);
	const resolveMeta = wordMetaResolver(lexicon, known, langTag);
	let wordCount = 0;
	let knownCount = 0;
	let expectedCount = 0;
	const unknown = new Set<string>();

	for (let lineIndex = 0; lineIndex < tokenized.length; lineIndex += 1) {
		const rawTokens = tokenized[lineIndex]!;
		let seenWord = false;
		for (let tokenIndex = 0; tokenIndex < rawTokens.length; tokenIndex += 1) {
			const rawToken = rawTokens[tokenIndex]!;
			if (!rawToken.word) continue;
			const first = !seenWord;
			seenWord = true;
			wordCount += 1;
			if (DIGITS_ONLY_RE.test(rawToken.text)) {
				knownCount += 1;
				expectedCount += 1;
				continue;
			}
			const firstChar = rawToken.text.charAt(0);
			const capital = firstChar !== fastLower(firstChar, langTag);
			const lower = fastLower(rawToken.text, langTag);
			const isName = capital && (!first || names.has(foldDiacritics(lower)));
			const meta = resolveMeta(lower, isName);
			if (!meta.fresh) {
				expectedCount += 1;
				if (!meta.assumed) knownCount += 1;
			}
			if (meta.fresh || meta.assumed) {
				unknown.add(meta.slug ?? lower);
			}
		}
	}
	return {
		coverage: Math.round((wordCount === 0 ? 1 : knownCount / wordCount) * 1000) / 1000,
		expected: Math.round((wordCount === 0 ? 1 : expectedCount / wordCount) * 1000) / 1000,
		wordCount,
		unknownCount: unknown.size,
	};
}
