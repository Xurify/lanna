import { formsOfEntry, MIN_PAIR_SENTENCES, pairSentences, type PairDef } from "./pairs.ts";
import { entryLemma, type LexiconEntry } from "./review.ts";
import { mixupStatus, type Mixup, type MixupRecord } from "./mixups.ts";
import type { StorySentence } from "./reading.ts";

interface CatchMark {
	pair: string;
	sentence: number;
	wrong: string;
	right: string;
	wrongSlug: string;
	rightSlug: string;
	rule: string;
	speaker: string;
}

export interface CatchDraftMark {
	sentence: number;
	wrong: string;
	right: string;
}

export const CATCH_MIN_MISSES = 2;
export const CATCH_RECENT_ITEMS = 5;

export interface CatchWord {
	slug: string;
	lemma: string;
	forms: string[];
}

export interface CatchTarget {
	pair: string;
	rule: string;
	speaker: string;
	wrong: CatchWord;
	right: CatchWord;
}

export interface CatchLexicon {
	entries: readonly LexiconEntry[];
	bySlug: ReadonlyMap<string, LexiconEntry>;
}

interface CatchChoice {
	record: MixupRecord;
	lexicon: CatchLexicon;
	pairs: readonly PairDef[];
	recentPairs: readonly string[];
	speaker: string;
}

type CatchCheck = { slip: CatchMark } | { reason: string };

function clean(form: string): string {
	return form
		.trim()
		.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "")
		.toLowerCase();
}

function formsOf(bySlug: ReadonlyMap<string, LexiconEntry>, slug: string): Set<string> {
	const entry = bySlug.get(slug);
	return new Set(entry ? formsOfEntry(entry) : []);
}

function catchWord(lexicon: CatchLexicon, slug: string): CatchWord {
	const entry = lexicon.bySlug.get(slug)!;
	return { slug, lemma: entryLemma(entry), forms: formsOfEntry(entry) };
}

function verifiedPairFor(
	lexicon: CatchLexicon,
	pairs: readonly PairDef[],
	ea: LexiconEntry,
	eb: LexiconEntry,
): PairDef | null {
	const key = [entryLemma(ea), entryLemma(eb)]
		.map((s) => s.toLowerCase())
		.sort()
		.join("~");
	const def = pairs.find(
		(p) =>
			[p.a, p.b]
				.map((s) => s.toLowerCase())
				.sort()
				.join("~") === key,
	);
	if (!def) return null;
	return pairSentences(lexicon.entries, def).length >= MIN_PAIR_SENTENCES ? def : null;
}

function direction(m: Mixup, bySlug: ReadonlyMap<string, LexiconEntry>): { wrong: string; right: string } | null {
	const last = m.seen?.[m.seen.length - 1];
	if (!last) return null;
	const asked = clean(last.answer);
	const aAsked = formsOf(bySlug, m.a).has(asked);
	const bAsked = formsOf(bySlug, m.b).has(asked);
	if (aAsked === bAsked) return null;
	return aAsked ? { right: m.a, wrong: m.b } : { right: m.b, wrong: m.a };
}

export function chooseCatch(input: CatchChoice): CatchTarget | null {
	if (!input.speaker) return null;
	const recent = new Set(input.recentPairs);
	const found: Array<{ m: Mixup; pair: PairDef; wrong: string; right: string }> = [];
	for (const m of Object.values(input.record)) {
		if (m.misses < CATCH_MIN_MISSES) continue;
		const ea = input.lexicon.bySlug.get(m.a);
		const eb = input.lexicon.bySlug.get(m.b);
		if (!ea || !eb) continue;
		const pair = verifiedPairFor(input.lexicon, input.pairs, ea, eb);
		if (!pair || recent.has(pair.id)) continue;
		const dir = direction(m, input.lexicon.bySlug);
		if (dir) found.push({ m, pair, ...dir });
	}
	found.sort(
		(x, y) =>
			Number(mixupStatus(y.m) === "active") - Number(mixupStatus(x.m) === "active") ||
			y.m.misses - x.m.misses ||
			y.m.lastAt.localeCompare(x.m.lastAt) ||
			x.pair.id.localeCompare(y.pair.id),
	);
	const best = found[0];
	if (!best) return null;
	return {
		pair: best.pair.id,
		rule: best.pair.rule,
		speaker: input.speaker,
		wrong: catchWord(input.lexicon, best.wrong),
		right: catchWord(input.lexicon, best.right),
	};
}

function wordOf(sentence: StorySentence, form: string): string | null {
	const want = clean(form);
	const hit = sentence.tokens.find((t) => t.word && t.text.toLowerCase() === want);
	return hit?.text ?? null;
}

function resolvesOnly(form: string, own: string, other: string, lexicon: CatchLexicon): boolean {
	const f = clean(form);
	return formsOf(lexicon.bySlug, own).has(f) && !formsOf(lexicon.bySlug, other).has(f);
}

export function verifyCatch(
	draft: CatchDraftMark | undefined,
	target: CatchTarget,
	sentences: readonly StorySentence[],
	lexicon: CatchLexicon,
	pairs: readonly PairDef[],
): CatchCheck {
	if (!draft) return { reason: "the model gave no mistake" };
	const ea = lexicon.bySlug.get(target.wrong.slug);
	const eb = lexicon.bySlug.get(target.right.slug);
	if (!ea || !eb) return { reason: "a word of the pair is not in the lexicon" };
	const pair = verifiedPairFor(lexicon, pairs, ea, eb);
	if (!pair || pair.id !== target.pair) return { reason: `the pair ${target.pair} is not one of the verified pairs` };
	const mistakeAt = sentences[draft.sentence];
	const repairAt = sentences[draft.sentence + 1];
	if (!mistakeAt || !repairAt) return { reason: "the mistake has no sentence to hold it, or no correction after it" };
	if (mistakeAt.who !== target.speaker || repairAt.who !== target.speaker)
		return { reason: "the mistake and its correction are not both the speaker's lines" };
	const rightForms = formsOf(lexicon.bySlug, target.right.slug);
	if (mistakeAt.tokens.some((t) => t.word && rightForms.has(t.text.toLowerCase())))
		return { reason: "the mistaken sentence also holds the right word" };
	const wrong = wordOf(mistakeAt, draft.wrong);
	if (!wrong || !resolvesOnly(draft.wrong, target.wrong.slug, target.right.slug, lexicon))
		return { reason: `"${draft.wrong}" is not a form of ${target.wrong.lemma} in the slip sentence` };
	const right = wordOf(repairAt, draft.right);
	if (!right || !resolvesOnly(draft.right, target.right.slug, target.wrong.slug, lexicon))
		return { reason: `the repair does not say a form of ${target.right.lemma}` };
	return {
		slip: {
			pair: pair.id,
			sentence: draft.sentence,
			wrong,
			right,
			wrongSlug: target.wrong.slug,
			rightSlug: target.right.slug,
			rule: pair.rule,
			speaker: target.speaker,
		},
	};
}
