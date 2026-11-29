import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isPracticeWidget, parseQuizRows, practiceReport } from "../src/core/practice-widgets.ts";

const quiz = JSON.stringify({
	title: "The instrumental",
	rows: [
		{
			sentence: "Ideš s ___.",
			options: ["kamaráta", "kamarátom", "kamaráti"],
			answer: 1,
			full: "s kamarátom",
			meaning: "with a friend",
		},
		{
			sentence: "Auto stojí pred ___.",
			options: ["domom", "domu", "dom"],
			answer: 0,
			full: "pred domom",
			meaning: "in front of the house",
		},
		{
			sentence: "Hovorím so ___.",
			options: ["sestrou", "sestru", "sestre"],
			answer: 0,
			full: "so sestrou",
			meaning: "with my sister",
		},
	],
});

const order = JSON.stringify({
	title: "Verb second",
	rows: [
		{ words: ["Homme", "lähen", "ma", "kooli."], meaning: "Tomorrow I am going to school." },
		{ words: ["Я", "живу", "в", "Москве."], extra: ["Москва"], meaning: "I live in Moscow." },
	],
});

const match = JSON.stringify({
	rows: [
		{ left: "s kamarátom", right: "with a friend" },
		{ left: "pred domom", right: "in front of the house" },
		{ left: "nad stolom", right: "above the table" },
	],
});

describe("practice widgets", () => {
	it("knows its fences", () => {
		assert.ok(isPracticeWidget("quiz") && isPracticeWidget("order") && isPracticeWidget("match"));
		assert.ok(!isPracticeWidget("declare") && !isPracticeWidget("mermaid"));
	});

	it("refuses data a widget could not grade", () => {
		assert.equal(parseQuizRows("{ not json"), null);
		assert.equal(parseQuizRows(JSON.stringify({ rows: [] })), null);
		assert.equal(
			parseQuizRows(JSON.stringify({ rows: [{ sentence: "x", options: ["a"], answer: 1, full: "a" }] })),
			null,
		);
		assert.equal(
			practiceReport("order", JSON.stringify({ rows: [{ words: [], meaning: "x" }] }), { answers: [""] }),
			null,
		);
	});

	it("reports a quiz", () => {
		assert.equal(
			practiceReport("quiz", quiz, { picks: [1, 0, 0] }),
			"I did the drill: all 3 right. A harder round, please.",
		);
		assert.equal(
			practiceReport("quiz", quiz, { picks: [0, 0, 1] }),
			"I did the drill: 1 of 3 right. I picked kamaráta in “Ideš s ___.” (it is s kamarátom) and sestru in “Hovorím so ___.” (it is so sestrou). Why?",
		);
	});

	it("reports a word-order drill in any script", () => {
		assert.equal(
			practiceReport("order", order, { answers: ["Homme lähen ma kooli.", "Я живу в Москве."] }),
			"I did the word-order drill: all 2 right. A harder round, please.",
		);
		assert.equal(
			practiceReport("order", order, { answers: ["Homme ma lähen kooli.", "Я живу в Москве."] }),
			"I did the word-order drill: 1 of 2 right. I wrote “Homme ma lähen kooli.” for “Tomorrow I am going to school.” (it is “Homme lähen ma kooli.”). Why?",
		);
	});

	it("reports a matching drill", () => {
		assert.equal(
			practiceReport("match", match, { slips: [] }),
			"I matched all 3 pairs first try. A harder set, please.",
		);
		assert.equal(
			practiceReport("match", match, {
				slips: [
					[0, 1],
					[0, 2],
				],
			}),
			"I matched the pairs: 2 of 3 first try. I paired s kamarátom with “in front of the house” and “above the table” (it is “with a friend”). Why?",
		);
	});

	it("ignores payloads that do not fit the drill", () => {
		assert.equal(practiceReport("quiz", quiz, { picks: [1, 0] }), null);
		assert.equal(practiceReport("quiz", quiz, { picks: [1, 0, 7] }), null);
		assert.equal(practiceReport("quiz", quiz, "1,0,0"), null);
		assert.equal(practiceReport("order", order, { answers: ["a"] }), null);
		assert.equal(practiceReport("match", match, { slips: [[0, 0]] }), null);
		assert.equal(practiceReport("match", match, { slips: [[0, 9]] }), null);
	});
});
