import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { vetPracticeDrill } from "../src/core/practice-widgets.ts";
import { checkSlovak } from "../src/core/slovak-check.ts";

const slovak = (sentence: string) => checkSlovak(sentence).issues[0]?.why ?? null;
const quizRow = (sentence: string, options: string[], answer: number, full: string) => ({
	sentence,
	gloss: "",
	options,
	answer,
	full,
	meaning: "",
});
const rowsOf = (vetted: { source: string } | null) => (JSON.parse(vetted!.source) as { rows: unknown[] }).rows;

describe("vetting a drill before it is shown", () => {
	it("keeps a sound quiz whole", () => {
		const source = JSON.stringify({
			rows: [
				quizRow("Ideš s ___.", ["kamaráta", "kamarátom", "kamaráti"], 1, "s kamarátom"),
				quizRow("Zajtra budem ___ knihu.", ["čítať", "prečítať", "prečítam"], 0, "budem čítať"),
			],
		});
		const vetted = vetPracticeDrill("quiz", source, slovak);
		assert.deepEqual(vetted!.dropped, []);
		assert.equal(rowsOf(vetted).length, 2);
	});

	it("leaves out a row whose answer repeats a word of the sentence", () => {
		const source = JSON.stringify({
			rows: [
				quizRow("Včera som ___ celú knihu.", ["čítal som", "prečítal som", "čítam"], 1, "prečítal som"),
				quizRow("Som v ___.", ["škola", "škole", "školu"], 1, "v škole"),
			],
		});
		const vetted = vetPracticeDrill("quiz", source, slovak);
		assert.equal(rowsOf(vetted).length, 1);
		assert.match(vetted!.dropped[0]!, /repeats “som”/);
	});

	it("leaves out a row the Slovak checker faults", () => {
		const source = JSON.stringify({
			rows: [quizRow("Idem do kina s ___.", ["sestre", "sestrou", "sestra"], 1, "s sestrou")],
		});
		const vetted = vetPracticeDrill("quiz", source, slovak);
		assert.equal(rowsOf(vetted).length, 0);
		assert.match(JSON.parse(vetted!.source).notice, /mistakes/);
	});

	it("leaves out repeated options, doubled words and duplicate pairs", () => {
		assert.equal(
			rowsOf(
				vetPracticeDrill(
					"quiz",
					JSON.stringify({ rows: [quizRow("Som v ___.", ["škole", "škole", "školu"], 0, "v škole")] }),
				),
			).length,
			0,
		);
		assert.equal(
			rowsOf(
				vetPracticeDrill("order", JSON.stringify({ rows: [{ words: ["Ja", "som", "som", "doma."], meaning: "x" }] })),
			).length,
			0,
		);
		const pairs = vetPracticeDrill(
			"match",
			JSON.stringify({
				rows: [
					{ left: "a", right: "x" },
					{ left: "b", right: "x" },
				],
			}),
		);
		assert.equal(rowsOf(pairs).length, 1);
	});

	it("drops a wrong word in an order drill that is also one of its words", () => {
		const vetted = vetPracticeDrill(
			"order",
			JSON.stringify({ rows: [{ words: ["Zajtra", "ti", "zavolám."], extra: ["ti", "ťa"], meaning: "x" }] }),
		);
		assert.deepEqual((rowsOf(vetted)[0] as { extra: string[] }).extra, ["ťa"]);
	});

	it("passes other scripts through with no checker", () => {
		const source = JSON.stringify({ rows: [quizRow("Я живу в ___.", ["Москва", "Москве", "Москву"], 1, "в Москве")] });
		assert.equal(rowsOf(vetPracticeDrill("quiz", source)).length, 1);
		assert.equal(vetPracticeDrill("quiz", "not json"), null);
	});
});
