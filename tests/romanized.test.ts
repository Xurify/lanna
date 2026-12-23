import assert from "node:assert/strict";
import { test } from "node:test";
import { compareAnswer, formSlip, inCyrillic, isRomanized } from "../src/core/index.ts";

const RU = "ru-RU";

test("Russian typed in Latin letters is graded as the Cyrillic word, across common spellings", () => {
	for (const [answer, spellings] of Object.entries({
		хорошо: ["khorosho", "horosho", "Horosho!", "xorošo"],
		русский: ["russkiy", "russkij", "russkii", "russky"],
		новый: ["novyy", "novyj", "novy"],
		ещё: ["eshchyo", "eshche", "yeshchyo"],
		жена: ["zhena", "žena"],
		семья: ["sem'ya", "sem’ya", "semya"],
		мать: ["mat'", "mat"],
		говорить: ["govorit'"],
		Россия: ["Rossiya", "rossija", "Rossia"],
		"по-русски": ["po-russki", "po russki"],
		"Кошка спит.": ["koshka spit"],
		"Да, конечно.": ["da, konechno"],
	}))
		for (const given of spellings) assert.equal(compareAnswer(answer, given, RU), "exact", `${given} for ${answer}`);
});

test("Latin letters do not blur two Russian forms", () => {
	for (const [answer, given] of [
		["говорить", "govorit"],
		["говорит", "govorit'"],
		["вернуться", "vernutsya"],
		["мой", "moi"],
		["книги", "knigy"],
		["книгу", "kniga"],
		["новые", "novyy"],
		["историй", "istorii"],
	] as const)
		assert.equal(compareAnswer(answer, given, RU), "wrong", `${given} for ${answer}`);
});

test("only a wholly Latin answer in Russian is read as romanized", () => {
	assert.equal(isRomanized("dom", RU), true);
	for (const [given, tag] of [
		["дом", RU],
		["дoм", RU],
		["dom", "sk-SK"],
		["dom", "et-EE"],
		["123", RU],
		["", RU],
	] as const)
		assert.equal(isRomanized(given, tag), false, `${given} ${tag}`);
	assert.equal(compareAnswer("дом", "дoм", RU), "exact");
	assert.equal(compareAnswer("дом", "dom", "sk-SK"), "wrong");
});

test("the app shows a Latin answer in Cyrillic, spelled as the word it matches", () => {
	assert.equal(inCyrillic("po-russki", RU, ["по-русски"]), "по-русски");
	assert.equal(inCyrillic("koshka spal", RU, ["Кошка спит."]), "Кошка спал");
	assert.equal(inCyrillic("novye", RU), "новые");
	assert.equal(inCyrillic("eto", RU), "это");
	assert.equal(inCyrillic("dom", "sk-SK", ["дом"]), "dom");
});

test("a wrong form typed in Latin letters is a wrong ending, not another word", () => {
	const at = { answer: "говорит", lemma: "говорить", forms: ["говорю", "говорят"] };
	assert.equal(formSlip({ ...at, given: "govoryat" }, RU), "same-word");
	assert.equal(formSlip({ ...at, given: "govorit'" }, RU), "base");
	assert.equal(formSlip({ ...at, given: "sobaka" }, RU), "other");
});
