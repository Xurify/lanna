import assert from "node:assert/strict";
import { test } from "node:test";
import { referenceBlocks, searchReference } from "../src/core/reference-search.ts";
import { referencePassages } from "../src/agent/tools/language.ts";

const chapters = {
	nouns: [
		"# Nouns",
		"## Locative",
		"Masculine inanimate nouns take -e (v dome), but -u after k, g, h, ch: v parku.",
		"| Pattern | Locative singular |\n| --- | --- |\n| dub | v dube |\n| stroj | v stroji |",
	].join("\n\n"),
	"grammar-core": "## Negation\n\nThe object of a negated verb stays in the accusative: nemám čas.",
};

test("a query finds the passage that states the point, with its chapter and heading", () => {
	const [first] = searchReference(referenceBlocks(chapters), "negated verb accusative nemám");
	assert.equal(first?.chapter, "grammar-core");
	assert.equal(first?.heading, "Negation");
});

test("a table row comes back with the table's header", () => {
	const found = searchReference(referenceBlocks(chapters), "stroj locative");
	assert.ok(found.some((p) => p.text.startsWith("| Pattern | Locative singular |") && p.text.includes("v stroji")));
});

test("diacritics and endings in a query still match", () => {
	const found = searchReference(referenceBlocks(chapters), "lokál -u v parku");
	assert.equal(found[0]?.heading, "Locative");
});

test("a query nothing shares returns no passage", () => {
	assert.deepEqual(searchReference(referenceBlocks(chapters), "zebra quantum"), []);
});

test("the real reference answers the genitive-of-negation question from grammar-core", () => {
	const text = referencePassages("negation genitive nemám čas");
	assert.match(text, /\[grammar-core · /u);
	assert.match(text, /never claim there is no rule/u);
});

test("the real reference ranks the passage whose heading names the case first", () => {
	const text = referencePassages("locative v parku v dome");
	assert.match(text.split("\n\n")[1] ?? "", /^\[nouns · Locative singular/u);
});

test("noisy weak-scoring tail passages are filtered out for verb valency questions", () => {
	const text = referencePassages(
		"why do I say verím ti for I trust you and verím v Boha for I believe in God? why does ti change the case",
	);
	assert.match(text.split("\n\n")[1] ?? "", /^\[valency-and-prepositions · /u);
	assert.doesNotMatch(text, /\[orthography-and-punctuation · 2\. `i\/í` or `y\/ý`\]/u);
});
