import assert from "node:assert/strict";
import { test } from "node:test";
import { loadLexicon } from "../src/agent/lexicon.ts";
import {
	FAST_COUNT,
	FAST_MAX_WPS,
	FAST_PASSES,
	REREAD_MAX_WPM,
	WPM_TARGET,
	fastPace,
	fastWindows,
	fastXp,
	pickKnown,
	rereadTarget,
	rereadXp,
	wordsPerMinute,
} from "../src/core/fluency.ts";
import { resolveWord } from "../src/server/reading.ts";

const lexicon = loadLexicon()!;
assert.ok(lexicon, "the Slovak lexicon loads");

function lookup(bound = 800) {
	const known = new Set<string>();
	for (const e of lexicon.entries)
		if ((e.rank !== undefined && e.rank <= bound) || e.origin === "curated" || e.cat === "Places") known.add(e.slug);
	return { resolve: (form: string) => resolveWord(lexicon, form, known), known };
}

test("pickKnown: six sentences with no stretch word at all, one per word, three to nine words, practiced ones first", () => {
	const l = lookup();
	const items = pickKnown(lexicon.entries, l, { seed: 7 });
	assert.equal(items.length, FAST_COUNT);
	assert.equal(new Set(items.map((i) => i.slug)).size, items.length);
	for (const i of items) {
		assert.ok(i.words >= 3 && i.words <= 9, `${i.sentence}: ${i.words} words`);
		assert.ok(i.translation.length > 0);
	}
	// A practiced sentence (answered right in a lesson) is taken first.
	const any = pickKnown(lexicon.entries, l, { seed: 3, count: 12 });
	const practiced = new Set([any[4]!.id]);
	const again = pickKnown(lexicon.entries, l, { seed: 9, practiced });
	assert.ok(
		again.some((i) => i.id === any[4]!.id && i.practiced),
		"the practiced sentence is in the round",
	);
	// Recent sentences are skipped while fresher ones remain.
	const recent = new Set(items.map((i) => i.id));
	const fresh = pickKnown(lexicon.entries, l, { seed: 7, recent });
	assert.ok(fresh.every((i) => !recent.has(i.id)));
});

test("fastWindows shrink and the XP counts passes, sentences and the finish", () => {
	const w = fastWindows(5);
	assert.equal(w.length, FAST_PASSES);
	assert.ok(w[0]! > w[1]! && w[1]! > w[2]!);
	assert.ok(fastWindows(8)[2]! > fastWindows(3)[2]!);
	assert.equal(fastXp(0, 0, 0), 0);
	assert.equal(fastXp(10, 2, 6), 10 * 2 + 2 * 4 + 8);
});

test("words a minute and the re-read XP: the read, a bonus for beating the bar, the question", () => {
	assert.equal(wordsPerMinute(120, 60_000), 120);
	assert.equal(wordsPerMinute(0, 1000), 0);
	assert.equal(rereadXp(90, WPM_TARGET.A2, true), 12 + 6 + 5);
	assert.equal(rereadXp(70, WPM_TARGET.A2, false), 12);
	assert.equal(rereadXp(90, 80, false), 12, "faster with the question missed earns no speed bonus");
	assert.equal(rereadXp(90, 95, true), 12 + 5, "not beating the bar earns no speed bonus");
	assert.equal(rereadXp(REREAD_MAX_WPM + 1, 80, true), 12 + 5, "skimming earns no speed bonus");
});

test("the re-read target: the level's guess, then the last pace, then the middle of the last three", () => {
	assert.equal(rereadTarget([], "A2"), WPM_TARGET.A2);
	assert.equal(rereadTarget([100], "A2"), 100);
	assert.equal(rereadTarget([100, 90], "A2"), 90);
	assert.equal(rereadTarget([60, 200, 90], "A2"), 90, "one fluke run does not set the bar");
	assert.equal(rereadTarget([300, 60, 200, 90], "A2"), 90, "only the last three count");
});

test("pace over a round: words a second, first pass against last, only where both counted", () => {
	const rep = (sentence: string, ms: number[], made = [true, true, true]) => ({
		itemId: sentence,
		slug: sentence,
		sentence,
		translation: "",
		passes: ms.map((m, i) => ({ ms: m, window: 9999, made: made[i] ?? true })),
	});
	assert.equal(fastPace([]), null);
	// Four words in 4 s, then in 2 s: one, then two words a second.
	assert.deepEqual(fastPace([rep("jeden dva tri Å¡tyri", [4000, 3000, 2000])]), { sentences: 1, first: 1, last: 2 });
	assert.equal(
		fastPace([rep("jeden dva tri Å¡tyri", [4000, 3000, 2000], [true, true, false])]),
		null,
		"a sentence whose last pass did not count is left out",
	);
	const timed = {
		itemId: "x",
		slug: "x",
		sentence: "jeden dva tri Å¡tyri",
		translation: "",
		passes: [
			{ ms: 5000, speechMs: 4000, window: 9999, made: true },
			{ ms: 4000, window: 9999, made: true },
			{ ms: 3000, speechMs: 2000, window: 9999, made: true },
		],
	};
	assert.deepEqual(
		fastPace([timed]),
		{ sentences: 1, first: 1, last: 2 },
		"the time spent speaking wins over the window clock",
	);
	// Four words in 0.4 s is ten words a second: a button pressed early, not speech.
	assert.ok(10 > FAST_MAX_WPS);
	assert.equal(
		fastPace([rep("jeden dva tri Å¡tyri", [400, 400, 400])]),
		null,
		"passes faster than speech are left out of the pace",
	);
});
