import assert from "node:assert/strict";
import { test } from "node:test";
import { formNameIn } from "../src/core/index.ts";
import { loadLexicon } from "../src/agent/lexicon.ts";

const slovak = (slug: string, word: string) => formNameIn(loadLexicon()!.bySlug.get(slug)!, word, "slovak", "sk-SK");

test("a Slovak verb form is named by its person, tense or command", () => {
	assert.equal(slovak("tvrdit", "tvrdia"), "they form");
	assert.equal(slovak("tvrdit", "tvrdí"), "he / she / it form");
	assert.equal(slovak("tvrdit", "tvrdila"), "she (past) form");
	assert.equal(slovak("ist", "pôjdem"), "I (future) form");
	assert.equal(slovak("zit", "ži"), "imperative singular");
});

test("a noun or adjective form lists every case it can be, in full words", () => {
	assert.equal(slovak("vecera", "večeru"), "accusative singular");
	assert.equal(slovak("vecera", "večere"), "genitive singular or nominative / accusative plural");
	assert.equal(slovak("vecera", "večeri"), "dative / locative singular");
	assert.equal(slovak("dobry", "dobrej"), "genitive / dative / locative feminine");
});

test("a form the table does not hold gets no name", () => {
	assert.equal(slovak("tvrdit", "tvrdie"), undefined);
	assert.equal(slovak("tvrdit", ""), undefined);
});

test("tagged languages use their own tags, and Estonian never gets an accusative", () => {
	const russian = {
		lemma: "говорить",
		cat: "Verbs",
		forms: ["говорю", "говорят"],
		formTags: { говорю: ["first-person present singular"], говорят: ["plural present third-person"] },
	};
	assert.equal(formNameIn(russian, "говорят", "russian", "ru-RU"), "they form");
	const estonian = {
		lemma: "raamat",
		cat: "Nouns",
		forms: ["raamatu", "raamatut"],
		formTags: {
			raamatu: ["genitive singular", "accusative genitive singular"],
			raamatut: ["partitive singular"],
		},
	};
	assert.equal(formNameIn(estonian, "raamatu", "estonian", "et-EE"), "genitive singular");
});
