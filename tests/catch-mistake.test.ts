import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { loadLexicon } from "../src/agent/lexicon.ts";
import * as core from "../src/core/catch-mistake.ts";
import { chooseCatch, type CatchLexicon, type CatchTarget } from "../src/core/catch-pair.ts";
import type { Mixup, MixupRecord } from "../src/core/mixups.ts";
import { PAIRS } from "../src/core/pairs.ts";

const lexicon = loadLexicon()!;
const slipLexicon: CatchLexicon = { entries: lexicon.entries, bySlug: lexicon.bySlug };
const AT = new Date("2026-11-06T09:00:00Z");

/** A mix-up on record with the last miss as evidence: the sentence asked for "kam" and the learner gave "kde". */
function mixup(a: string, b: string, misses: number): Mixup {
	const at = "2026-11-02T10:00:00.000Z";
	return {
		a,
		b,
		words: [a, b],
		since: "2026-11-01T10:00:00.000Z",
		lastAt: at,
		misses,
		hits: 0,
		seen: [{ at, sentence: "Kam ideš?", answer: "Kam", given: "kde" }],
	};
}

/** The kam/kde target, chosen the way the server chooses it. */
function kamTarget(): CatchTarget {
	const record: MixupRecord = { "kam~kde": mixup("kam", "kde", 2) };
	const target = chooseCatch({ record, lexicon: slipLexicon, pairs: PAIRS, recentPairs: [], speaker: "item" });
	assert.ok(target, "kam and kde qualify with two misses");
	return target;
}

const GOOD = {
	sentences: [
		{ sk: "Ideme na výlet.", en: "We are going on a trip." },
		{ sk: "Kde ideme dnes?", en: "Where are we going today?" },
		{ sk: "Kam, nie kde! Ideme do centra.", en: "Where to, not where! We are going downtown." },
	],
	slip: { sentence: 1, wrong: "Kde", right: "Kam" },
};

function build(draft: {
	sentences: Array<{ sk: string; en: string }>;
	slip: { sentence: number; wrong: string; right: string };
}) {
	return core.buildCatchItem({
		id: "item-1",
		now: AT,
		model: "faux:catch",
		draft,
		target: kamTarget(),
		lexicon: slipLexicon,
		pairs: PAIRS,
	});
}

function goodItem() {
	const built = build(GOOD);
	assert.ok("item" in built, "the good draft is kept");
	return built.item;
}

describe("the model's reply", () => {
	it("reads the first JSON object, even inside a code fence", () => {
		const text =
			'Here it is:\n```json\n{"sentences":[{"sk":"A.","en":"a."},{"sk":"B.","en":"b."},{"sk":"C.","en":"c."}],"slip":{"sentence":1,"wrong":"Kde","right":"Kam"}}\n```';
		const d = core.parseCatchDraft(text);
		assert.ok(d);
		assert.equal(d.sentences.length, 3);
		assert.deepEqual(d.slip, { sentence: 1, wrong: "Kde", right: "Kam" });
	});

	it("refuses a reply with one sentence, no slip, or a slip index that is not a whole number", () => {
		assert.equal(
			core.parseCatchDraft('{"sentences":[{"sk":"A.","en":""}],"slip":{"sentence":0,"wrong":"A","right":"B"}}'),
			null,
		);
		assert.equal(core.parseCatchDraft('{"sentences":[{"sk":"A.","en":""},{"sk":"B.","en":""}]}'), null);
		assert.equal(
			core.parseCatchDraft(
				'{"sentences":[{"sk":"A.","en":""},{"sk":"B.","en":""}],"slip":{"sentence":1.5,"wrong":"A","right":"B"}}',
			),
			null,
		);
		assert.equal(core.parseCatchDraft("no json here"), null);
	});
});

describe("building an item from a draft", () => {
	it("keeps the item, finds the wrong word's token, and shows only the sentences up to it", () => {
		const item = goodItem();
		assert.equal(item.slip.token, 0, "Kde is the first token of sentence 1");
		assert.equal(item.slip.wrongSlug, kamTarget().wrong.slug);
		const view = core.viewOf(item);
		assert.equal(view.sentences.length, 2, "the context and the wrong sentence, not the correction");
		assert.equal(
			view.sentences.flat().some((t) => t.text === "Kam"),
			false,
			"the right word is not shown before the answer",
		);
		assert.equal("slip" in view, false, "the view carries no answer");
	});

	it("refuses a draft where the right word is in the wrong sentence", () => {
		const built = build({
			...GOOD,
			sentences: [GOOD.sentences[0]!, { sk: "Kde ideme, kam?", en: "" }, GOOD.sentences[2]!],
		});
		assert.ok("reason" in built);
		assert.match(built.reason, /right word/);
	});

	it("refuses a wrong sentence that holds the wrong word twice", () => {
		const built = build({
			...GOOD,
			sentences: [GOOD.sentences[0]!, { sk: "Kde ideme, kde?", en: "" }, GOOD.sentences[2]!],
		});
		assert.ok("reason" in built);
		assert.match(built.reason, /2 times/);
	});

	it("refuses a wrong word that is not in the wrong sentence", () => {
		const built = build({ ...GOOD, slip: { sentence: 1, wrong: "Kam", right: "Kam" } });
		assert.ok("reason" in built);
		assert.match(built.reason, /not a form/);
	});

	it("refuses an item with no correction after the wrong sentence", () => {
		const built = build({
			sentences: [GOOD.sentences[0]!, GOOD.sentences[1]!],
			slip: { sentence: 1, wrong: "Kde", right: "Kam" },
		});
		assert.ok("reason" in built);
		assert.match(built.reason, /correction/);
	});
});

describe("tapping and typing", () => {
	it("a tap is right only on the wrong word itself", () => {
		const item = goodItem();
		assert.equal(core.isTapRight(item, { sentence: 1, token: 0 }), true);
		assert.equal(core.isTapRight(item, { sentence: 1, token: 2 }), false, "another word in the sentence");
		assert.equal(core.isTapRight(item, { sentence: 0, token: 0 }), false, "the same token in the context sentence");
	});

	it("the typed word is graded like a lesson answer: exact, accents, or wrong", () => {
		assert.equal(core.gradeTyped("Kam", "kam", "sk-SK"), "exact");
		assert.equal(core.gradeTyped("Kam", "  Kam ", "sk-SK"), "exact");
		assert.equal(core.gradeTyped("kam", "kám", "sk-SK"), "accents");
		assert.equal(core.gradeTyped("Kam", "kde", "sk-SK"), "wrong");
		assert.equal(core.gradeTyped("Kam", "", "sk-SK"), "wrong");
	});
});
