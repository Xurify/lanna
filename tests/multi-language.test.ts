import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { compareAnswer, diacriticSlips, foldDiacritics } from "../src/core/language.ts";
import { getPairsForLanguage } from "../src/core/pairs.ts";
import { entryLemma, exampleText, mintCard, pickClozeExample } from "../src/core/review.ts";
import { scriptFor } from "../src/core/speak-script.ts";

describe("multi-language grading, card minting, and missing-asset fallbacks", () => {
	it("folds diacritics and scores Czech, Romanian, Russian, and Slovak answers", () => {
		assert.equal(foldDiacritics("Příliš žluťoučký kůň úpěl ďábelské ódy"), "Prilis zlutoucky kun upel dabelske ody");
		assert.equal(foldDiacritics("Câinele mănâncă pâine în curte"), "Cainele mananca paine in curte");
		assert.equal(foldDiacritics("o țară frumoasă cu școală"), "o tara frumoasa cu scoala");
		assert.equal(foldDiacritics("Môj dĺžeň a mäkčeň"), "Moj dlzen a makcen");
		assert.equal(foldDiacritics("Ёлка и ёж"), "Елка и еж");

		assert.deepEqual(diacriticSlips("děkuji", "dekuji"), [1]);
		assert.deepEqual(diacriticSlips("apă", "apa"), [2]);

		assert.equal(compareAnswer("děkuji", "děkuji", "cs-CZ"), "exact");
		assert.equal(compareAnswer("děkuji", "dekuji", "cs-CZ"), "accents");
		assert.equal(compareAnswer("děkuji", "prosím", "cs-CZ"), "wrong");
		assert.equal(compareAnswer("apă", "apă", "ro-RO"), "exact");
		assert.equal(compareAnswer("apă", "apa", "ro-RO"), "accents");
		assert.equal(compareAnswer("apă", "cafea", "ro-RO"), "wrong");
	});

	it("mints cloze cards from generic lemma/text entries", () => {
		const sampleEntry = {
			slug: "kava",
			lemma: "káva",
			cat: "Nouns",
			pos: "noun",
			related: [],
			en: "coffee",
			examples: [
				{
					text: "Mám rád černou kávu.",
					src: "curated",
					cloze: { answer: "kávu", at: 15 },
					en: "I like black coffee.",
				},
			],
		};
		assert.equal(entryLemma(sampleEntry), "káva");
		assert.equal(exampleText(sampleEntry.examples[0]!), "Mám rád černou kávu.");
		const exampleIndex = pickClozeExample(sampleEntry);
		assert.equal(exampleIndex, 0);
		const card = mintCard(sampleEntry, exampleIndex!, new Date("2026-11-01T00:00:00Z"))!;
		assert.equal(card.lemma, "káva");
		assert.equal(card.answer, "kávu");
		assert.equal(card.sentence, "Mám rád černou kávu.");
	});

	it("falls back cleanly for languages without shipped pairs or scripted scenes", () => {
		assert.deepEqual(getPairsForLanguage("russian"), []);
		assert.deepEqual(getPairsForLanguage("czech"), []);
		assert.ok(getPairsForLanguage("slovak").length > 0);
		assert.ok(scriptFor("cafe", "russian") !== undefined);
		assert.ok(scriptFor("cafe", "estonian") !== undefined);
		assert.equal(scriptFor("cafe", "czech"), undefined);
		assert.equal(scriptFor("cafe", "romanian"), undefined);
		assert.ok(scriptFor("cafe", "slovak") !== undefined);
	});
});
