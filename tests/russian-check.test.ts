import assert from "node:assert/strict";
import fs from "node:fs";
import { describe, it } from "node:test";
import { checkRussian } from "../src/core/russian-check.ts";
import { scriptFor, sceneOptionText } from "../src/core/speak-script.ts";
import { SPEAK_SCENES } from "../src/core/speak.ts";

const TRAPS: Array<[rule: string, text: string]> = [
	["hushing-spelling", "Я жыву в Москве."],
	["velar-spelling", "Пять книгы на столе."],
	["mixed-script", "Я читаю kнигу."],
	["reflexive-ending", "Она училася в школе."],
	["reflexive-ending", "Он вернулсь домой."],
	["tsya-tsa", "Я хочу учится."],
	["tsya-tsa", "Он учиться в школе."],
	["tsya-tsa", "Мне нравиться читать."],
	["vocalized-preposition", "Я с мной."],
	["pronoun-case", "Я говорил о ты."],
	["n-pronoun", "Я говорил с им."],
	["location-case", "Я живу в Москву."],
	["na-place", "Мы стоим в остановке."],
	["k-dative", "Я иду к мама."],
	["preposition-case", "Я живу у мама."],
	["animate-accusative", "Я вижу брат."],
	["gender-agreement", "Это моя дом."],
	["ne-separate", "Небыло времени."],
	["potomu-chto", "Я пришёл, потомучто устал."],
	["chtoby", "Я хочу, что бы ты пришёл."],
	["budu-perfective", "Я буду прочитать книгу."],
	["phase-perfective", "Я начал прочитать книгу."],
];

const CLEAN = [
	"Я живу в Москве.",
	"Он хочет учиться.",
	"Она учится в школе.",
	"Я занимаюсь спортом.",
	"Мне нравится читать.",
	"Я говорил с ним.",
	"Я говорил о тебе.",
	"Я иду к маме.",
	"Я вижу брата.",
	"Это мой дом.",
	"Не было времени.",
	"Я пришёл, потому что устал.",
	"Я хочу, чтобы ты пришёл.",
	"Я буду читать книгу.",
	"Я начал читать книгу.",
	"Мы стоим на остановке.",
	"Я знаю, что бы ты сказал.",
];

describe("the Russian checker", () => {
	it("catches each trap with the rule that names it", () => {
		for (const [rule, text] of TRAPS) {
			const rules: string[] = checkRussian(text).issues.map((i) => i.rule);
			assert.ok(rules.includes(rule), `${text}: expected ${rule}, got ${rules.join(",") || "nothing"}`);
		}
	});

	it("covers at least ten distinct traps", () => {
		assert.ok(new Set(TRAPS.map(([rule]) => rule)).size >= 10);
	});

	it("passes the correct version of each trap", () => {
		for (const text of CLEAN) assert.deepEqual(checkRussian(text).issues, [], text);
	});

	it("finds nothing in the shipped stories", () => {
		const dir = "curriculum/russian/stories";
		for (const file of fs.readdirSync(dir)) {
			const story = JSON.parse(fs.readFileSync(`${dir}/${file}`, "utf-8")) as { sentences: Array<{ sk: string }> };
			for (const s of story.sentences) assert.deepEqual(checkRussian(s.sk).issues, [], `${file}: ${s.sk}`);
		}
	});

	it("finds nothing in the scripted scenes' tutor lines and right answers", () => {
		for (const scene of SPEAK_SCENES) {
			const script = scriptFor(scene.id, "russian");
			if (!script) continue;
			for (const turn of script.turns) {
				assert.deepEqual(checkRussian(turn.tutor.text ?? "").issues, [], turn.tutor.text);
				const right = sceneOptionText(turn.options.find((o) => o.correct)!);
				assert.deepEqual(checkRussian(right).issues, [], right);
			}
		}
	});
});
