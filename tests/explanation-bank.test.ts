import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { explanationContextFor } from "../src/agent/explanation-bank.ts";
import { slovakLookup } from "../src/agent/lexicon.ts";
import { isExplanationQuestion, isReferenceLookupTurn } from "../src/core/explain-question.ts";
import {
	BANK_INTRO,
	explanationNote,
	explanationNoteForEntries,
	matchExplanations,
	PARTIAL_BANK_INTRO,
	parseExplanationBank,
} from "../src/core/explanation-bank.ts";
import { checkSlovak, ownReplyNote } from "../src/core/slovak-check.ts";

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
			"Explain why it is v parku and not v dome",
			"Can you explain again why it's v parku and not v parke?",
			"Explain demonstratives with examples",
			"How can I tell from the word that deň is masculine but jeseň is feminine?",
		])
			assert.ok(isExplanationQuestion(question), question);
	});

	it("leaves greetings, translations, follow-ups and app notes alone", () => {
		for (const question of [
			"Ahoj!",
			"Ďakujem, to je všetko.",
			"Translate 'I am hungry'",
			"[practice result] 3 of 4",
			"ok",
			"Explain it another way",
			"Explain that simpler",
			"Explain again",
			"Can you explain that again?",
			"Simpler",
			"I don't get it",
			"I don't understand",
		])
			assert.ok(!isExplanationQuestion(question), question);
	});
});

describe("the explanation bank", () => {
	it("parses the shipped file with clean learner-facing formatting and checked Slovak", () => {
		assert.ok(shipped.length >= 30);
		assert.equal(new Set(shipped.map((entry) => entry.id)).size, shipped.length);
		const lookup = slovakLookup() ?? undefined;
		for (const entry of shipped) {
			assert.ok(entry.topic.length > 10, `${entry.id} topic`);
			assert.ok(entry.asked.length > 0, `${entry.id} asked`);
			assert.ok(entry.checked.length > 0, `${entry.id} checked`);
			assert.ok(entry.body.length > 80, `${entry.id} body`);
			assert.doesNotMatch(entry.body, /do not say:/iu, `${entry.id} still has Do not say:`);
			assert.doesNotMatch(entry.body, /```text/iu, `${entry.id} still has a raw text fence`);

			const spans = [...entry.body.matchAll(/`say:\s*([^`]+)`/gu)].map((match) => match[1]!);
			for (const span of spans) {
				assert.ok(!span.includes("*"), `${entry.id} say span has starred wrong form: ${span}`);
				assert.ok(!span.trim().startsWith("-"), `${entry.id} say span starts with bare dash: ${span}`);
				assert.deepEqual(checkSlovak(span, lookup).issues, [], `${entry.id} say span issue: ${span}`);
			}

			for (const sentence of entry.body.split(/(?<=[.!?])\s+|\n+/u)) {
				const nonMetaIssues = checkSlovak(sentence, lookup).issues.filter(
					(issue) => issue.rule !== "vocalized-preposition" && issue.fix,
				);
				if (nonMetaIssues.length > 0) {
					assert.equal(ownReplyNote(sentence, "", lookup), null, `${entry.id} uncontrasted slip: ${sentence}`);
				}
			}
		}
	});

	it("refuses an entry without a Topic:, Asked: or Checked: line", () => {
		assert.throws(() => parseExplanationBank("## x\nAsked: a\nChecked: c\n\nbody"), /Topic:/);
		assert.throws(() => parseExplanationBank("## x\nTopic: t\nAsked: a\n\nbody"), /Checked:/);
	});

	it("matches the entry on the question's topic first", () => {
		assert.equal(ids("Why is it v parku but v dome?")[0], "locative-endings");
		assert.equal(ids("Why is nie je two words but nemám is one?")[0], "negation");
		assert.equal(ids("What is the genitive plural of žena, and why does it look like that?")[0], "genitive-plural");
		assert.equal(ids("When do I say ísť and when chodiť?")[0], "motion-verbs");
	});

	it("matches whole words only", () => {
		const bank = parseExplanationBank("## ten\nTopic: x\nAsked: ten\nChecked: x\n\nbody");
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

	it("marks partial entry notes with the partial-match warning instead of the full checked banner", () => {
		const entry = shipped.find((item) => item.id === "past-tense")!;
		const partialNote = explanationNoteForEntries([entry], { partial: true }) ?? "";
		const fullNote = explanationNoteForEntries([entry]) ?? "";
		assert.ok(partialNote.startsWith(PARTIAL_BANK_INTRO));
		assert.ok(!partialNote.startsWith(BANK_INTRO));
		assert.ok(fullNote.startsWith(BANK_INTRO));
	});

	it("matches the topic, not a generic single word", () => {
		assert.deepEqual(ids("why is it nezabudni si kľúče but nezatváraj okno?"), ["imperative"]);
		assert.deepEqual(ids("why do I write ticho (quiet) with an i after the t but ten (that) with an e?"), [
			"i-y-spelling",
		]);
		assert.deepEqual(ids("why is it čítal som dve hodiny but prečítal som to za dve hodiny?"), ["aspect"]);
		assert.deepEqual(ids("why do i write nie som with a space but nebol and nebude without one?"), ["negation"]);
		assert.deepEqual(ids("why do people say v Rakúsku and na Slovensku? which ending goes with the country?"), [
			"v-na-places",
		]);
		assert.equal(ids("When do I use sa and when si?")[0], "sa-and-si");
		assert.equal(ids("Why do I say čítal som but just on čítal?")[0], "past-tense");
		assert.equal(ids("why is it peter mi to dal? why does mi have to be second in the sentence")[0], "clitic-order");
	});
});

describe("explanationContextFor", () => {
	it("sends only the checked explanation when the bank matches, without noisy raw-question passages", () => {
		const note = explanationContextFor("Why is it v parku but v dome?") ?? "";
		assert.ok(note.includes("### locative-endings"));
		assert.ok(!note.includes("[Reference passages for this question]"));
		assert.ok(!note.includes("Genitive singular"));
	});

	it("falls back to reference passages when no bank entry matches, excluding wiki authoring docs", () => {
		const note = explanationContextFor("Why do I say ďakujem za pomoc but ďakujem ti?") ?? "";
		assert.ok(note.includes("[Reference passages for this question]"));
		assert.ok(!note.includes("slovak-wiki-authoring"));
		assert.equal(explanationContextFor("Ahoj, ako sa máš?"), null);
	});

	it("attaches reference passages on sentence checks, register, false-friend, clock-time, and pushback turns without matching greetings", () => {
		for (const question of [
			"My Czech friend says horký čaj. Does horký mean hot in Slovak too?",
			"Can I write Stretnutie zrušili kvôli chorobe in a formal email?",
			"Can I just use ty with my new colleague, who is older than me?",
			"How do I open and close a formal letter to Mrs Nováková?",
			"Is this right? Bojím sa tmy.",
			"Check my sentence: Zaujímam sa o histórii a často čítam knihy o vojne.",
			"What time is pol tretej?",
			"Can I say Som ho videl včera?",
		]) {
			assert.ok(isReferenceLookupTurn(question), question);
			assert.ok(!isExplanationQuestion(question), `should stay non-explanation: ${question}`);
			const context = explanationContextFor(question) ?? "";
			assert.ok(context.includes("[Reference passages for this question]"), question);
			assert.ok(!context.includes("[Checked explanations for this question]"), question);
		}
		for (const casual of [
			"Ahoj!",
			"Ďakujem, to je všetko.",
			"ok",
			"Idem domov.",
			"Translate 'I am hungry'",
			"Chcem sa učiť po slovensky.",
			"Explain it another way",
		]) {
			assert.equal(isReferenceLookupTurn(casual), false, casual);
			assert.equal(explanationContextFor(casual), null, casual);
		}
	});
});
