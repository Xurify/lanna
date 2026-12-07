import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import { buildPairsLesson, PAIR_UNIT_IDS, type UnitId } from "../src/core/lesson.ts";
import { MIN_PAIR_SENTENCES, PAIRS, pairSentences, pairsWithSentences } from "../src/core/pairs.ts";
import type { LexiconEntry } from "../src/core/review.ts";

const entries = (JSON.parse(fs.readFileSync("curriculum/slovak/lexicon.json", "utf-8")) as { words: LexiconEntry[] })
	.words;

test("a pair with fewer than three verified sentences is dropped", () => {
	const entry = (sk: string, sentences: number): LexiconEntry =>
		({
			slug: sk,
			sk,
			en: "to test",
			cat: "Verbs",
			examples: Array.from({ length: sentences }, (_, index) => ({
				sk: `${sk} ${index}`,
				en: `to test ${index}`,
				src: "curated",
				cloze: { answer: sk, at: 0 },
			})),
		}) as unknown as LexiconEntry;
	const pair = { id: "thin", a: "robiť", b: "urobiť", rule: "r", bridge: "b", chapter: "moving" };
	assert.equal(pairsWithSentences([entry("robiť", 1), entry("urobiť", 1)], [pair]).length, 0);
	assert.equal(pairsWithSentences([entry("robiť", 2), entry("urobiť", 1)], [pair]).length, 1);
});

test("every shipped pair meets the sentence floor and produces valid choose reps", () => {
	for (const pair of PAIRS) {
		const count = pairSentences(entries, pair).length;
		assert.ok(count >= MIN_PAIR_SENTENCES, `${pair.id}: only ${count} verified sentences`);
	}
	assert.equal(pairsWithSentences(entries).length, PAIRS.length);

	for (const id of PAIR_UNIT_IDS) {
		const chapterId = id.slice("pairs-".length);
		const pairs = PAIRS.filter((pair) => pair.chapter === chapterId);
		const plan = buildPairsLesson(entries, id as UnitId, { seed: 5 });
		assert.equal(plan.items.length, 12, id);
		for (const item of plan.items) {
			const pair = pairs.find((candidate) => candidate.id === item.pair!.id)!;
			assert.ok(pair, `${id}: ${item.id} names a pair of the chapter`);
			assert.equal(item.kind, "choose", item.id);
			assert.deepEqual([...(item.options ?? [])].sort(), [pair.a, pair.b].sort(), item.id);
			assert.equal(item.options!.filter((option) => option === item.answer).length, 1, item.id);
			assert.equal(item.before + item.form + item.after, item.sentence, item.id);
		}
	}
});

test("buildPairsLesson is deterministic per seed and prioritizes fresh sentences over recent ones", () => {
	const first = buildPairsLesson(entries, "pairs-town" as UnitId, { seed: 42 });
	const repeat = buildPairsLesson(entries, "pairs-town" as UnitId, { seed: 42 });
	assert.deepEqual(first, repeat);

	const recent = new Set(first.items.slice(0, 6).map((item) => item.id));
	const next = buildPairsLesson(entries, "pairs-town" as UnitId, { seed: 42, recent });
	for (const item of next.items) {
		if (recent.has(item.id)) break;
		assert.ok(!recent.has(item.id));
	}
	assert.ok(next.items.some((item) => !recent.has(item.id)));

	const otherSeed = buildPairsLesson(entries, "pairs-town" as UnitId, { seed: 43 });
	assert.notDeepEqual(
		first.items.map((item) => item.id),
		otherSeed.items.map((item) => item.id),
	);
});
