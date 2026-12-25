/**
 * PHONOLOGICAL ACQUISITION TESTS (2026-11).
 *
 * Verifies the empirical phonology engine:
 * 1. Articulatory motor cues & diagnostic guidance: tests/sound-notes.test.tsx
 * 2. Functional Load weighting in pronunciation scoring
 * 3. Cross-linguistic contrast prioritization (PAM-L2)
 * 4. Slovak voicing assimilation & orthographic de-biasing
 * 5. Minimal-pair dataset validity & Ear Gym 2AFC exercise generator
 */

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
	contrastSpans,
	createEarGymExercise,
	EAR_GYM_ROUND,
	earGymRound,
	earGymXp,
	getPhonologyData,
	getPhonologyPairs,
	type PhonologyPair,
} from "../src/core/phonology.ts";
import { hasRhythmPage } from "../src/core/rhythm.ts";
import { getSoundNote } from "../src/core/sound-notes.ts";

const PHONOLOGY_PAIRS = getPhonologyData("slovak")!.pairs;

describe("Bundled phonology datasets validation", () => {
	const bundledLangs = ["slovak", "russian", "estonian"];

	for (const lang of bundledLangs) {
		describe(`${lang} dataset`, () => {
			test("loads dataset by language id", () => {
				const data = getPhonologyData(lang);
				assert.ok(data, `Dataset exists for ${lang}`);
				assert.equal(data.language, lang);
				assert.ok(data.pairs.length > 0, `${lang} has pairs`);
				assert.ok(data.families.length > 0, `${lang} has declared families`);
			});

			test("every pair is well-formed with distinct words, distinct IPAs, and unique IDs", () => {
				const data = getPhonologyData(lang);
				assert.ok(data);
				const ids = new Set<string>();
				for (const p of data.pairs) {
					assert.ok(p.id, `Pair has id in ${lang}`);
					assert.ok(!ids.has(p.id), `Duplicate pair id '${p.id}' in ${lang}`);
					ids.add(p.id);

					assert.notEqual(p.a, p.b, `Words '${p.a}' and '${p.b}' must differ in pair ${p.id}`);
					assert.notEqual(p.ipaA, p.ipaB, `IPAs '${p.ipaA}' and '${p.ipaB}' must differ in pair ${p.id}`);
					assert.ok(p.meaningA && p.meaningB, `Pair ${p.id} has meanings`);
					assert.ok(p.cue && p.cue.length > 5, `Pair ${p.id} has cue`);
					assert.ok(
						p.cue.length <= 100,
						`Pair ${p.id}: the cue is ${p.cue.length} characters; over 100 it runs past the three lines the card keeps for it on a phone`,
					);
					assert.ok(p.exampleA && p.exampleB, `Pair ${p.id} has examples`);
				}
			});

			test("each example sentence holds its word in exactly that form", () => {
				const data = getPhonologyData(lang);
				assert.ok(data);
				const holds = (word: string, sentence: string) =>
					sentence
						.toLowerCase()
						.split(/[^\p{L}]+/u)
						.includes(word.toLowerCase());
				for (const p of data.pairs) {
					assert.ok(holds(p.a, p.exampleA), `${p.id}: "${p.exampleA}" does not hold "${p.a}"`);
					assert.ok(holds(p.b, p.exampleB), `${p.id}: "${p.exampleB}" does not hold "${p.b}"`);
				}
			});

			test("the letters a contrast names are found in both words, where the words differ", () => {
				const data = getPhonologyData(lang);
				assert.ok(data);
				for (const p of data.pairs) {
					const spans = contrastSpans(p);
					assert.ok(spans, `${p.id}: no letters to mark for "${p.contrast}"`);
					const [left, right] = p.contrast.split(",")[0]!.split(" and ");
					assert.equal(p.a.slice(...spans.a).toLowerCase(), left);
					assert.equal(p.b.slice(...spans.b).toLowerCase(), right);
					assert.equal(
						p.a.slice(0, spans.a[0]),
						p.b.slice(0, spans.b[0]),
						`${p.id}: the words differ before the marked letters`,
					);
					assert.equal(
						p.a.slice(spans.a[1]),
						p.b.slice(spans.b[1]),
						`${p.id}: the words differ after the marked letters`,
					);
				}
			});

			test("every pair's family is declared in the file", () => {
				const data = getPhonologyData(lang);
				assert.ok(data);
				const declared = new Set(data.families.map((f) => f.id));
				for (const p of data.pairs) {
					assert.ok(declared.has(p.family), `Family '${p.family}' in pair ${p.id} must be declared in ${lang}`);
				}
			});

			test("every family has at least 3 pairs", () => {
				const data = getPhonologyData(lang);
				assert.ok(data);
				for (const f of data.families) {
					const count = data.pairs.filter((p) => p.family === f.id).length;
					assert.ok(count >= 3, `Family '${f.id}' in ${lang} must have at least 3 pairs, got ${count}`);
				}
			});
		});
	}

	test("returns null for unknown language id", () => {
		assert.equal(getPhonologyData("unknown"), null);
		assert.equal(getPhonologyData(""), null);
		assert.equal(getPhonologyData(undefined), null);
		assert.equal(getPhonologyData("sk"), null);
		assert.deepEqual(getPhonologyPairs("unknown"), []);
	});

	test("hasRhythmPage is true for Slovak and false for Russian and other languages", () => {
		assert.equal(hasRhythmPage("slovak"), true);
		assert.equal(hasRhythmPage("russian"), false);
		assert.equal(hasRhythmPage("estonian"), false);
	});

	test("sound notes belong to one language and never show for another", () => {
		assert.notEqual(getSoundNote("ť", "slovak"), null);
		assert.equal(getSoundNote("ť", "russian"), null);
		assert.equal(getSoundNote("ť", "estonian"), null);
		assert.equal(getSoundNote("ť", undefined), null);
		assert.equal(hasRhythmPage(undefined), false);
	});
});

describe("Slovak phonology minimal pairs dataset", () => {
	test("contains verified minimal pairs across all five key families", () => {
		assert.ok(PHONOLOGY_PAIRS.length >= 15, "At least 15 curated minimal pairs exist");
		const families = new Set(PHONOLOGY_PAIRS.map((p) => p.family));
		assert.ok(families.has("vowel_length"), "Covers vowel length");
		assert.ok(families.has("palatals"), "Covers palatal stops");
		assert.ok(families.has("syllabic_liquids"), "Covers syllabic liquids");
		assert.ok(families.has("diphthongs"), "Covers diphthong ô");
		assert.ok(families.has("voicing"), "Covers voicing");
	});

	test("every pair is distinct, well-formed, and carries examples", () => {
		for (const p of PHONOLOGY_PAIRS) {
			assert.ok(p.id, "Pair has id");
			assert.notEqual(p.a, p.b, `Twins '${p.a}' and '${p.b}' must differ`);
			assert.notEqual(p.ipaA, p.ipaB, `Pair ${p.id} must have distinct IPAs: ${p.ipaA} vs ${p.ipaB}`);
			assert.ok(p.ipaA && p.ipaB, `Pair ${p.id} must have IPA for both`);
			assert.ok(p.meaningA && p.meaningB, `Pair ${p.id} must have English meanings`);
			assert.ok(p.cue.length > 10, `Pair ${p.id} has descriptive cue`);
			assert.ok(p.exampleA.length > 5 && p.exampleB.length > 5, `Pair ${p.id} has example sentences`);
		}
	});

	test("filters pairs by family and functional load", () => {
		const vowelPairs = getPhonologyPairs("slovak", { family: "vowel_length" });
		assert.ok(vowelPairs.length > 0);
		assert.ok(vowelPairs.every((p) => p.family === "vowel_length"));

		const highFlPairs = getPhonologyPairs("slovak", { minFunctionalLoad: "high" });
		assert.ok(highFlPairs.length > 0);
		assert.ok(highFlPairs.every((p) => p.functionalLoad === "high"));

		const russianHardSoft = getPhonologyPairs("russian", { family: "hard_soft" });
		assert.ok(russianHardSoft.length >= 5);
		assert.ok(russianHardSoft.every((p) => p.family === "hard_soft"));
	});
});

describe("Ear Gym (HVPT) 2AFC exercise generator", () => {
	const samplePair: PhonologyPair = {
		id: "pas-vs-pas",
		family: "vowel_length",
		a: "pas",
		b: "pás",
		ipaA: "pas",
		ipaB: "paːs",
		meaningA: "passport",
		meaningB: "belt / strip",
		contrast: "/a/ vs /aː/",
		functionalLoad: "high",
		cue: "Hold /aː/ twice as long as /a/.",
		exampleA: "Môj pas je tu.",
		exampleB: "Zapnite si pás.",
	};

	test("generates 2AFC options with exactly one correct answer", () => {
		const ex0 = createEarGymExercise(samplePair, 0);
		assert.equal(ex0.targetWord, "pas");
		assert.equal(ex0.targetMember, "a");
		assert.equal(ex0.options.length, 2);
		assert.equal(ex0.options.filter((o) => o.isCorrect).length, 1);
		assert.equal(ex0.genderPrompt, "female");

		const ex1 = createEarGymExercise(samplePair, 1);
		assert.equal(ex1.targetWord, "pás");
		assert.equal(ex1.targetMember, "b");
		assert.equal(ex1.options.length, 2);
		assert.equal(ex1.options.filter((o) => o.isCorrect).length, 1);
		assert.equal(ex1.genderPrompt, "female");

		const ex2 = createEarGymExercise(samplePair, 2);
		assert.equal(ex2.genderPrompt, "male", "Alternates speaker gender for multi-talker HVPT variability");
	});
});

describe("Ear Gym round", () => {
	test("a round has the round size, even from a pool smaller than it", () => {
		assert.equal(earGymRound(PHONOLOGY_PAIRS, 7).length, EAR_GYM_ROUND);
		const small = getPhonologyPairs("slovak", { family: "diphthongs" });
		assert.ok(small.length < EAR_GYM_ROUND);
		const round = earGymRound(small, 7);
		assert.equal(round.length, EAR_GYM_ROUND);
		assert.ok(round.every((trial) => small.some((p) => p.id === trial.pairId)));
	});

	test("the same seed gives the same round, another seed a different one", () => {
		const words = (seed: number) =>
			earGymRound(PHONOLOGY_PAIRS, seed)
				.map((trial) => trial.targetWord)
				.join(" ");
		assert.equal(words(42), words(42));
		assert.notEqual(words(42), words(43));
	});

	test("the word played is not always the same member of the pair", () => {
		const members = new Set(earGymRound(PHONOLOGY_PAIRS, 3, 40).map((trial) => trial.targetMember));
		assert.deepEqual([...members].sort(), ["a", "b"]);
	});

	test("pickRoundPairs does not repeat the same pair consecutively when pool > 1", () => {
		const round = earGymRound(PHONOLOGY_PAIRS, 123, 30);
		for (let i = 1; i < round.length; i++) {
			assert.notEqual(round[i]!.pairId, round[i - 1]!.pairId, `Consecutive pairId must not match at index ${i}`);
		}
	});

	test("an empty pool gives no round", () => {
		assert.deepEqual(earGymRound([], 1), []);
	});

	test("XP is two per pair heard right, and five more for a perfect round", () => {
		assert.equal(earGymXp(0, EAR_GYM_ROUND), 0);
		assert.equal(earGymXp(9, EAR_GYM_ROUND), 18);
		assert.equal(earGymXp(EAR_GYM_ROUND, EAR_GYM_ROUND), 25);
		assert.equal(earGymXp(0, 0), 0);
	});
});

describe("contrastSpans", () => {
	test("marks one letter, a letter pair, and a letter that only one word has more of", () => {
		assert.deepEqual(contrastSpans({ a: "pas", b: "pás", contrast: "a and á" }), { a: [1, 2], b: [1, 2] });
		assert.deepEqual(contrastSpans({ a: "mesto", b: "miesto", contrast: "e and ie" }), { a: [1, 2], b: [1, 3] });
		assert.deepEqual(contrastSpans({ a: "мат", b: "мать", contrast: "т and ть" }), { a: [2, 3], b: [2, 4] });
		assert.deepEqual(
			contrastSpans({ a: "rad", b: "raď", contrast: "d and ď, heard as t and ť at the end of a word" }),
			{ a: [2, 3], b: [2, 3] },
		);
	});

	test("gives null when the contrast does not name letters of the words", () => {
		assert.equal(contrastSpans({ a: "pas", b: "pás", contrast: "/a/ vs /aː/" }), null);
		assert.equal(contrastSpans({ a: "pas", b: "pás", contrast: "o and ô" }), null);
	});
});
