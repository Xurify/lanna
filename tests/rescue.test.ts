/**
 * GETTING UNSTUCK (2026-12-07): the moves a learner says are found in their
 * own turns without diacritics or punctuation, help fades only after talks
 * where the move was said unaided, a talk that needed the line counts back,
 * the help is priced, and every language's kit names all six moves with lines
 * its own keys recognise. Pure apart from reading the three kits.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import { describe, it } from "node:test";
import {
	ownMoves,
	rescueAnswerSays,
	RESCUE_MOVE_IDS,
	rescueCost,
	rescueRecordOf,
	rescuesSaid,
	rescueSupport,
	type RescueKit,
	type RescueLine,
	type RescueRecord,
} from "../src/core/rescue.ts";

const kit = (lang: string): RescueKit =>
	JSON.parse(fs.readFileSync(`curriculum/${lang}/rescue.json`, "utf-8")) as RescueKit;

const SK: RescueLine[] = kit("slovak").lines;
const RU: RescueLine[] = kit("russian").lines;

const record = (r: Partial<RescueRecord>): RescueRecord => ({ said: [], started: [], shown: [], ...r });

describe("rescuesSaid", () => {
	it("finds a move without the diacritics or the punctuation", () => {
		assert.deepEqual(rescuesSaid(["Ako sa povie, ehm, kaviareň?"], SK), ["ask-word"]);
		assert.deepEqual(rescuesSaid(["moment rozmyslam"], SK), ["hold"]);
		assert.deepEqual(rescuesSaid(["Môžete to ZOPAKOVAŤ, prosím?"], SK), ["again"]);
	});

	it("reads Cyrillic", () => {
		assert.deepEqual(rescuesSaid(["Помедленнее, пожалуйста!"], RU), ["slower"]);
		assert.deepEqual(rescuesSaid(["Это что-то вроде стола"], RU), ["describe"]);
	});

	it("does not count a key inside another word", () => {
		assert.deepEqual(rescuesSaid(["Momentálne nie."], SK), []);
	});

	it("lists the moves in the panel's order, once each", () => {
		assert.deepEqual(rescuesSaid(["Pomalšie, prosím.", "Moment.", "Pomalšie!"], SK), ["hold", "slower"]);
	});
});

describe("rescueSupport", () => {
	it("starts with the whole line for every move", () => {
		const support = rescueSupport([]);
		assert.ok(RESCUE_MOVE_IDS.every((id) => support[id] === "whole"));
	});

	it("steps back after a talk where the move was said unaided, then again after a second", () => {
		const unaided = record({ said: ["ask-word"] });
		assert.equal(rescueSupport([unaided])["ask-word"], "start");
		assert.equal(rescueSupport([unaided, undefined, unaided])["ask-word"], "name");
	});

	it("does not count a move said after its line was opened", () => {
		const helped = record({ said: ["describe"], shown: ["describe"] });
		assert.deepEqual(ownMoves(helped), []);
		assert.equal(rescueSupport([helped, helped])["describe"], "whole");
	});

	it("brings the line back when a faded move needs help again", () => {
		const unaided = record({ said: ["hold"] });
		const helped = record({ started: ["hold"] });
		assert.equal(rescueSupport([unaided, unaided, helped])["hold"], "start");
	});

	it("counts only the last ten talks", () => {
		const unaided = record({ said: ["again"] });
		const quiet = Array.from({ length: 10 }, () => record({}));
		assert.equal(rescueSupport([unaided, unaided, ...quiet])["again"], "whole");
	});
});

describe("rescueCost", () => {
	it("prices the start at 1 XP and the whole line at 2, the start included", () => {
		assert.equal(rescueCost(record({ started: ["hold"] })), 1);
		assert.equal(rescueCost(record({ shown: ["hold"] })), 2);
		assert.equal(rescueCost(record({ started: ["hold"], shown: ["hold"] })), 2);
	});

	it("prices the start at 2 XP once the move is the learner's own", () => {
		assert.equal(rescueCost(record({ started: ["slower"] }), { slower: "name" }), 2);
	});
});

describe("rescueRecordOf", () => {
	it("keeps only known moves and drops what the client cannot set", () => {
		assert.deepEqual(rescueRecordOf({ started: ["hold", "shout"], shown: "describe", cost: -9 }), {
			said: [],
			started: ["hold"],
			shown: [],
		});
		assert.equal(rescueRecordOf(null), undefined);
	});
});

describe("the kits", () => {
	for (const lang of ["slovak", "russian", "estonian"]) {
		it(`${lang} names all six moves, and each line is found by its own keys`, () => {
			const lines = kit(lang).lines;
			assert.deepEqual(
				lines.map((l) => l.move),
				RESCUE_MOVE_IDS,
			);
			for (const line of lines) {
				assert.deepEqual(rescuesSaid([line.text], [line]), [line.move], `${lang} ${line.move}: "${line.text}"`);
				assert.ok(line.start.length < line.text.length, `${lang} ${line.move}: the start gives less than the line`);
			}
		});
	}
});

describe("the drill before the call", () => {
	const line = (move: string) => SK.find((l) => l.move === move)!;
	it("accepts the line typed without diacritics or punctuation", () => {
		assert.ok(rescueAnswerSays("mozete to zopakovat", line("again")));
		assert.ok(rescueAnswerSays("Ako sa povie", line("ask-word")));
	});
	it("refuses another move's line", () => {
		assert.ok(!rescueAnswerSays("Pomalšie, prosím.", line("again")));
		assert.ok(!rescueAnswerSays("ako", line("ask-word")));
	});
	it("accepts every kit's own line for its move", () => {
		for (const lang of ["slovak", "russian", "estonian"])
			for (const l of kit(lang).lines) assert.ok(rescueAnswerSays(l.text, l), `${lang} ${l.move}`);
	});
});
