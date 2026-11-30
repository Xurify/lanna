import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { explanationContextFor } from "../src/agent/explanation-bank.ts";
import { isExplanationQuestion } from "../src/core/explain-question.ts";
import { explanationNote, matchExplanations, parseExplanationBank } from "../src/core/explanation-bank.ts";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const shipped = parseExplanationBank(fs.readFileSync(path.join(ROOT, "curriculum/slovak/explanations.md"), "utf8"));
const ids = (question: string) => matchExplanations(shipped, question).map((entry) => entry.id);

describe("isExplanationQuestion", () => {
	it("catches questions about why a form is what it is", () => {
		for (const question of [
			"Why is it v parku but v dome?",
			"When do I use sa and when si?",
			"How do I conjugate pracovať?",
			"Prečo je to nie je a nie neje?",
			"Is it tri hodiny or tri hodín?",
			"What is the genitive plural of žena?",
		])
			assert.ok(isExplanationQuestion(question), question);
	});

	it("leaves greetings, translations and app notes alone", () => {
		for (const question of [
			"Ahoj!",
			"Ďakujem, to je všetko.",
			"Translate 'I am hungry'",
			"[practice result] 3 of 4",
			"ok",
		])
			assert.ok(!isExplanationQuestion(question), question);
	});
});

describe("the explanation bank", () => {
	it("parses the shipped file, every entry with words to match and the chapters it was checked against", () => {
		assert.ok(shipped.length >= 30);
		assert.equal(new Set(shipped.map((entry) => entry.id)).size, shipped.length);
		for (const entry of shipped) {
			assert.ok(entry.asked.length > 0, entry.id);
			assert.ok(entry.checked.length > 0, entry.id);
			assert.ok(entry.body.length > 80, entry.id);
		}
	});

	it("refuses an entry without an Asked: or Checked: line", () => {
		assert.throws(() => parseExplanationBank("## x\nAsked: a\n\nbody"), /Checked/);
	});

	it("matches the entry on the question's topic first", () => {
		assert.equal(ids("Why is it v parku but v dome?")[0], "locative-endings");
		assert.equal(ids("Why is nie je two words but nemám is one?")[0], "negation");
		assert.equal(ids("What is the genitive plural of žena, and why does it look like that?")[0], "genitive-plural");
		assert.equal(ids("When do I say ísť and when chodiť?")[0], "motion-verbs");
	});

	it("matches whole words only", () => {
		const bank = parseExplanationBank("## ten\nAsked: ten\nChecked: x\n\nbody");
		assert.deepEqual(matchExplanations(bank, "Why tento?"), []);
		assert.equal(matchExplanations(bank, "Why ten?").length, 1);
	});

	it("gives no note when nothing matches", () => {
		assert.equal(explanationNote(shipped, "Why is the sky blue?"), null);
		assert.match(
			explanationNote(shipped, "Why v parku?") ?? "",
			/^\[Checked explanations for this question\][\s\S]*### locative-endings/,
		);
	});
});

describe("explanationContextFor", () => {
	it("sends the checked explanations, then the reference passages, beside a why question only", () => {
		const note = explanationContextFor("Why is it v parku but v dome?") ?? "";
		assert.ok(note.indexOf("### locative-endings") >= 0);
		assert.ok(note.indexOf("[Reference passages for this question]") > note.indexOf("### locative-endings"));
		assert.equal(explanationContextFor("Ahoj, ako sa máš?"), null);
	});
});
