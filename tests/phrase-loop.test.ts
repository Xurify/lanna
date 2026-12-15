/**
 * The repeat player's order and timing, and the generated cheatsheet draft.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { draftFallbackTitle, draftUserPrompt, parseDraft } from "../src/core/cheatsheet-draft.ts";
import { CheatsheetParseError, parseSheetText } from "../src/core/cheatsheets.ts";
import { loopItems, loopPasses, nextLoopIndex, repeatRoomMs } from "../src/core/phrase-loop.ts";

describe("phrase loop", () => {
	const sections = parseSheetText(
		"Greetings\nahoj | | hi\nďakujem | | thank you\nCafé\nkávu, prosím | | a coffee, please",
	);

	it("plays every phrase in sheet order across sections", () => {
		const items = loopItems(sections);
		assert.deepEqual(
			items.map((i) => [i.sectionTitle, i.rowIndex, i.row.text]),
			[
				["Greetings", 0, "ahoj"],
				["Greetings", 1, "ďakujem"],
				["Café", 0, "kávu, prosím"],
			],
		);
	});

	it("plays slow then normal, or normal only", () => {
		assert.deepEqual(loopPasses("slow-then-normal"), [{ slow: true }, { slow: false }]);
		assert.deepEqual(loopPasses("normal"), [{ slow: false }]);
	});

	it("leaves room to repeat, longer for longer phrases, within bounds", () => {
		assert.equal(repeatRoomMs(0), 1500);
		assert.equal(repeatRoomMs(2000), 2600);
		assert.equal(repeatRoomMs(60_000), 8000);
	});

	it("wraps around both ends", () => {
		assert.equal(nextLoopIndex(2, 3, 1), 0);
		assert.equal(nextLoopIndex(0, 3, -1), 2);
		assert.equal(nextLoopIndex(0, 0, 1), 0);
	});
});

describe("cheatsheet draft", () => {
	it("reads the title and phrases, ignoring code fences", () => {
		const draft = parseDraft("```\nTitle: **At the café**\n\nOrdering\nkávu, prosím | | a coffee, please\n```", "x");
		assert.equal(draft.title, "At the café");
		assert.equal(draft.sections.length, 1);
		assert.equal(draft.sections[0]!.rows[0]!.meaning, "a coffee, please");
		assert.ok(!draft.text.includes("Title:"));
	});

	it("falls back to the prompt for the title", () => {
		const draft = parseDraft("Ordering\nkávu, prosím | | a coffee, please", draftFallbackTitle("ordering coffee"));
		assert.equal(draft.title, "Ordering coffee");
	});

	it("says so when the model wrote no phrases", () => {
		assert.throws(
			() => parseDraft("Title: Nothing\nSorry, I cannot.", "x"),
			(err: unknown) => {
				assert.ok(err instanceof CheatsheetParseError);
				assert.match(err.message, /did not write any phrases/);
				return true;
			},
		);
	});

	it("asks for a change or a different sheet when regenerating", () => {
		assert.ok(!draftUserPrompt({ prompt: "café" }).includes("previous"));
		assert.match(
			draftUserPrompt({ prompt: "café", previous: "a | | b", change: "more questions" }),
			/this change: more questions/,
		);
		assert.match(draftUserPrompt({ prompt: "café", previous: "a | | b" }), /different sheet/);
	});
});
