import {
	buildItem,
	buildLesson,
	candidatesFor,
	classifyExample,
	isUnitId,
	rng,
	shuffle,
	unitInfo,
	type LessonItem,
	type LessonPlan,
	type UnitId,
} from "./lesson.ts";
import {
	drillable,
	mixupItem,
	mixupKey,
	mixupLexicon,
	mixupRule,
	mixupStatus,
	NO_FRAMES,
	pairSentenceId,
	twinsOf,
	type MixupLexicon,
	type MixupProbe,
	type MixupRecord,
} from "./mixups.ts";
import { entryLemma, type LexiconEntry } from "./review.ts";

export interface PersonalPractice {
	words: string[];
	units: UnitId[];
	pairs: Array<[string, string]>;
	focus: string[];
	shown: string[];
}

const MIN_UNIT_SENTENCES = 3;

const verified = (e: LexiconEntry) => e.examples.some((x) => x.cloze && !x.rejected);

function entryOfLemma(lex: MixupLexicon, lemma: string): LexiconEntry | undefined {
	const list = lex.byLemma.get(lemma.trim().toLocaleLowerCase("sk-SK")) ?? [];
	return list.filter(verified).sort((a, b) => (a.rank ?? 100_000) - (b.rank ?? 100_000))[0];
}

export function resolvePractice(
	raw: { words: string[]; units: string[]; pairs: Array<[string, string]> } | undefined,
	focus: string[],
	entries: readonly LexiconEntry[],
	frames: readonly MixupProbe[] = NO_FRAMES,
): PersonalPractice | null {
	if (!raw) return null;
	const lex = mixupLexicon(entries, frames);
	const words = [...new Set(raw.words.map((w) => entryOfLemma(lex, w)?.slug).filter((s): s is string => !!s))];
	const units = [...new Set(raw.units.filter(isUnitId))].filter(
		(u) => unitInfo(u).kind !== "pairs" && candidatesFor(entries, u).length >= MIN_UNIT_SENTENCES,
	);
	const pairs: Array<[string, string]> = [];
	for (const [x, y] of raw.pairs) {
		const a = entryOfLemma(lex, x);
		const b = entryOfLemma(lex, y);
		if (
			!a ||
			!b ||
			a === b ||
			pairs.some((p) => mixupKey(...p) === mixupKey(a.slug, b.slug)) ||
			!drillable(lex, a.slug, b.slug)
		)
			continue;
		pairs.push([a.slug, b.slug]);
	}
	if (words.length + units.length + pairs.length === 0) return null;
	const lemma = (slug: string) => entryLemma(lex.bySlug.get(slug)!);
	const shown = [
		...pairs.map(([a, b]) => `${lemma(a)} / ${lemma(b)}`),
		...words.map(lemma),
		...units.map((u) => unitInfo(u).title),
	];
	return { words, units, pairs, focus: focus.slice(0, 3), shown };
}

export function buildPersonalLesson(
	entries: readonly LexiconEntry[],
	practice: PersonalPractice | null | undefined,
	record: MixupRecord | undefined,
	opts: { seed: number; length?: number; recent?: ReadonlySet<string>; frames?: readonly MixupProbe[] },
): LessonPlan {
	const rand = rng(opts.seed);
	const length = opts.length ?? 12;
	if (!practice) return { unit: "words", items: [], focus: "personal" };
	const lex = mixupLexicon(entries, opts.frames ?? NO_FRAMES);
	const fresh = <T>(list: T[], id: (x: T) => string) => [
		...list.filter((x) => !opts.recent?.has(id(x))),
		...list.filter((x) => opts.recent?.has(id(x))),
	];
	const pools: LessonItem[][] = [];
	for (const [a, b] of practice.pairs) {
		const key = mixupKey(a, b);
		const m = record?.[key];
		const open = !!m && mixupStatus(m) === "active";
		const rule = mixupRule(m ?? { a, b }, lex);
		const sentences = fresh(shuffle(twinsOf(lex, a, b), rand), pairSentenceId);
		const sides = [sentences.filter((x) => x.member === "a"), sentences.filter((x) => x.member === "b")];
		const turns: LessonItem[] = [];
		for (let i = 0; turns.length < 4 && (sides[0]!.length || sides[1]!.length); i++) {
			const side = sides[i % 2]!.length ? sides[i % 2]! : sides[(i + 1) % 2]!;
			turns.push(mixupItem(side.shift()!, { key, m: { a, b }, probe: !open, ...rule }, lex, rand));
		}
		pools.push(turns);
	}
	for (const slug of practice.words) {
		const entry = lex.bySlug.get(slug);
		if (!entry) continue;
		const indexes = fresh(
			shuffle(
				entry.examples.flatMap((x, i) => (x.cloze && !x.rejected ? [i] : [])),
				rand,
			),
			(i) => `${slug}#${i}`,
		);
		pools.push(
			indexes.slice(0, 2).map((index) => {
				const unit = classifyExample(entry, entry.examples[index]!) ?? "words";
				return buildItem({ entry, index, unit }, "type", [entryLemma(entry)], rand);
			}),
		);
	}
	for (const unit of practice.units) {
		pools.push(
			buildLesson(entries, unit, {
				seed: opts.seed,
				recent: opts.recent,
				pattern: ["type", "type", "type", "type"],
				length: 4,
			}).items,
		);
	}
	const items: LessonItem[] = [];
	const used = new Set<string>();
	while (items.length < length && pools.some((p) => p.length)) {
		for (const pool of pools) {
			if (items.length >= length) break;
			let next = pool.shift();
			while (next && used.has(next.id)) next = pool.shift();
			if (!next) continue;
			used.add(next.id);
			items.push(next);
		}
	}
	return { unit: "words", items, focus: "personal" };
}
