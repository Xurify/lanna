import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { checkNote, checkText, hasChecker, ownReplyNoteFor } from "../src/core/language-check.ts";
import { MIXUP_FAMILIES, mixupFamiliesFor } from "../src/core/mixups.ts";
import { scriptFor } from "../src/core/speak-script.ts";
import { SPEAK_SCENES } from "../src/core/speak.ts";

describe("checking by course language", () => {
	it("sends each checked language to its own rules and the rest to none", () => {
		assert.ok(hasChecker("slovak") && hasChecker("russian") && hasChecker("estonian"));
		assert.equal(hasChecker("czech"), false);
		assert.equal(checkText("czech", "Mám rád kávu."), null);
		assert.equal(checkText("russian", "Это моя дом.")!.issues[0]!.rule, "gender-agreement");
		assert.equal(checkText("estonian", "Ma ei tulen homme.")!.issues[0]!.rule, "negation-verb-form");
		assert.equal(checkText("estonian", "Это моя дом.")!.issues.length, 0);
	});

	it("writes a note only when a rule fired", () => {
		assert.equal(checkNote(checkText("russian", "Это мой дом.")!), null);
		assert.match(checkNote(checkText("russian", "Это моя дом.")!)!, /мой дом/);
	});

	it("flags the tutor's own Russian slip", () => {
		const note = ownReplyNoteFor("russian", "Отлично! Это моя дом.", "Где ты живёшь?");
		assert.match(note!, /мой дом/);
	});

	it("leaves a quote of the learner's own mistake alone", () => {
		assert.equal(ownReplyNoteFor("russian", "Вы написали «моя дом».", "Это моя дом."), null);
	});

	it("leaves a contrast with its fix alone", () => {
		assert.equal(ownReplyNoteFor("estonian", "Mitte „ma ei tulen”, vaid „ma ei tule”.", "Tere"), null);
		assert.equal(ownReplyNoteFor("russian", "Не «моя дом», а «мой дом».", "Привет"), null);
	});

	it("flags the tutor's own Estonian slip and stays silent for unchecked languages", () => {
		assert.match(ownReplyNoteFor("estonian", "Väga hea! Ma ei tulen homme.", "Tere")!, /ei tule/);
		assert.equal(ownReplyNoteFor("czech", "Cokoliv.", "Ahoj"), null);
	});
});

describe("mix-up families for Russian and Estonian", () => {
	for (const language of ["russian", "estonian"]) {
		it(`${language}: each family has a one-line rule, a bridge and distinct twins`, () => {
			const families = mixupFamiliesFor(language);
			assert.ok(families.length >= 5, `${language}: ${families.length} families`);
			for (const family of families) {
				assert.ok(family.rule.length > 0 && !family.rule.includes("\n"), family.id);
				assert.ok(family.bridge.length > 0 && !family.bridge.includes("\n"), family.id);
				assert.ok(family.pairs.length > 0, family.id);
				for (const [a, b] of family.pairs) assert.notEqual(a, b, family.id);
			}
		});
	}

	it("no family id is shared across languages", () => {
		const ids = [...MIXUP_FAMILIES, ...mixupFamiliesFor("russian"), ...mixupFamiliesFor("estonian")].map((f) => f.id);
		assert.equal(new Set(ids).size, ids.length);
	});

	it("a language with no file has no families", () => {
		assert.deepEqual(mixupFamiliesFor("czech"), []);
	});
});

describe("scripted scenes for Russian and Estonian", () => {
	for (const language of ["russian", "estonian"]) {
		it(`${language}: at least five scenes, each with six to ten turns of three options and one right answer`, () => {
			const scripts = SPEAK_SCENES.map((scene) => scriptFor(scene.id, language)).filter((s) => s !== undefined);
			assert.ok(scripts.length >= 5, `${language}: ${scripts.length} scenes`);
			for (const script of scripts) {
				assert.ok(script.turns.length >= 6 && script.turns.length <= 10, script.scene);
				for (const turn of script.turns) {
					assert.ok(turn.tutor.text && turn.tutor.en, script.scene);
					assert.equal(turn.options.length, 3, script.scene);
					assert.equal(turn.options.filter((o) => o.correct).length, 1, script.scene);
					assert.ok(turn.options.find((o) => o.correct)!.lemmas?.length, script.scene);
					for (const wrong of turn.options.filter((o) => !o.correct)) assert.ok(wrong.why, script.scene);
					assert.equal(new Set(turn.options.map((o) => o.text)).size, 3, script.scene);
				}
			}
		});
	}
});

describe("the chat board in Russian and Estonian", () => {
	it("drops a glossed phrase its language's checker would fix", async () => {
		const { boardPhrases } = await import("../src/core/chat-board.ts");
		const reply = '`say: мой дом` = "my house". `say: моя дом` = "my house".';
		assert.deepEqual(boardPhrases([reply], "russian"), [{ phrase: "мой дом", meaning: "my house" }]);
		assert.deepEqual(boardPhrases(['`say: ma ei tulen` = "I am not coming".'], "estonian"), []);
	});
});
