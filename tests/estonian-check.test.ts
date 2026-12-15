import assert from "node:assert/strict";
import fs from "node:fs";
import { describe, it } from "node:test";
import { checkEstonian } from "../src/core/estonian-check.ts";
import { scriptFor, sceneOptionText } from "../src/core/speak-script.ts";
import { SPEAK_SCENES } from "../src/core/speak.ts";

const TRAPS: Array<[rule: string, text: string]> = [
	["mixed-script", "Tеre!"],
	["negation-verb-form", "Ma ei tulen homme."],
	["negation-partitive", "Mul ei ole auto."],
	["negation-partitive", "Mul pole auto."],
	["infinitive-choice", "Ma tahan minema."],
	["infinitive-choice", "Ma hakkan minna."],
	["meeldima-allative", "Mina meeldib kohv."],
	["verb-agreement", "Ma elab Tallinnas."],
	["verb-agreement", "Nad elab Tallinnas."],
	["olema-person", "Sina on kodus."],
	["location-case", "Ma elan Tallinnasse."],
	["location-case", "Ma lähen kodus."],
	["postposition-genitive", "Laud peal on raamat."],
	["partitive-pronoun", "Ma armastan sina."],
];

const CLEAN = [
	"Tere!",
	"Ma ei tule homme.",
	"Mul ei ole autot.",
	"Mul pole raha.",
	"Ma tahan minna.",
	"Ma hakkan minema.",
	"Mulle meeldib kohv.",
	"Ma elan Tallinnas.",
	"Nad elavad Tallinnas.",
	"Sina oled kodus.",
	"Ta on kodus.",
	"Ma lähen koju.",
	"Laua peal on raamat.",
	"Ma armastan sind.",
];

describe("the Estonian checker", () => {
	it("catches each trap with the rule that names it", () => {
		for (const [rule, text] of TRAPS) {
			const rules: string[] = checkEstonian(text).issues.map((i) => i.rule);
			assert.ok(rules.includes(rule), `${text}: expected ${rule}, got ${rules.join(",") || "nothing"}`);
		}
	});

	it("covers at least ten distinct traps", () => {
		assert.ok(new Set(TRAPS.map(([rule]) => rule)).size >= 10);
	});

	it("passes the correct version of each trap", () => {
		for (const text of CLEAN) assert.deepEqual(checkEstonian(text).issues, [], text);
	});

	it("finds nothing in the shipped stories", () => {
		const dir = "curriculum/estonian/stories";
		for (const file of fs.readdirSync(dir)) {
			const story = JSON.parse(fs.readFileSync(`${dir}/${file}`, "utf-8")) as { sentences: Array<{ sk: string }> };
			for (const s of story.sentences) assert.deepEqual(checkEstonian(s.sk).issues, [], `${file}: ${s.sk}`);
		}
	});

	it("finds nothing in the scripted scenes' tutor lines and right answers", () => {
		for (const scene of SPEAK_SCENES) {
			const script = scriptFor(scene.id, "estonian");
			if (!script) continue;
			for (const turn of script.turns) {
				assert.deepEqual(checkEstonian(turn.tutor.text ?? "").issues, [], turn.tutor.text);
				const right = sceneOptionText(turn.options.find((o) => o.correct)!);
				assert.deepEqual(checkEstonian(right).issues, [], right);
			}
		}
	});
});
