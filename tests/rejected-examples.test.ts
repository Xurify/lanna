import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { candidatesFor } from "../src/core/lesson.ts";
import { pickClozeExample, type LexiconEntry } from "../src/core/review.ts";

describe("rejected examples", () => {
	it("are skipped by both lesson candidate selection and review card minting", () => {
		const entry = {
			slug: "skola",
			sk: "škola",
			en: "school",
			cat: "Nouns",
			gender: "feminine",
			examples: [
				{
					sk: "Idem do školy.",
					en: "I go to school.",
					src: "tatoeba",
					cloze: { answer: "školy", at: 8 },
					rejected: true,
				},
				{
					sk: "Bez školy to nejde.",
					en: "Without school it does not work.",
					src: "tatoeba",
					cloze: { answer: "školy", at: 4 },
				},
			],
		} as unknown as LexiconEntry;

		const candidates = candidatesFor([entry], "gen");
		assert.equal(candidates.length, 1);
		assert.equal(candidates[0]!.index, 1);
		assert.equal(pickClozeExample(entry), 1);
	});
});
