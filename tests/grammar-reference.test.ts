import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import {
	buildDeclensionTable,
	buildLexiconPronounReference,
	caseReferenceFor,
	pronounReferenceFor,
	SLOVAK_CASE_REFERENCE,
} from "../src/core/grammar-reference.ts";
import { lookupGrammarWords } from "../src/server/grammar-lookup.ts";
import type { Course } from "../src/core/course.ts";
import type { LexiconEntry } from "../src/core/review.ts";

const lexicon = JSON.parse(fs.readFileSync("curriculum/slovak/lexicon.json", "utf-8")) as {
	words: LexiconEntry[];
};
const estonianCourse = JSON.parse(fs.readFileSync("curriculum/estonian/course.json", "utf-8")) as Course;
const russianCourse = JSON.parse(fs.readFileSync("curriculum/russian/course.json", "utf-8")) as Course;

function findWord(lemma: string): LexiconEntry {
	const found = lexicon.words.find((entry) => entry.sk === lemma);
	assert.ok(found, `${lemma} should exist in curriculum/slovak/lexicon.json`);
	return found;
}

test("caseReferenceFor covers Slovak, Russian, and Estonian with verified questions and jargon-free text", () => {
	assert.equal(SLOVAK_CASE_REFERENCE.N.question, "kto? čo?");
	assert.equal(SLOVAK_CASE_REFERENCE.G.question, "koho? čoho?");
	assert.equal(SLOVAK_CASE_REFERENCE.D.question, "komu? čomu?");
	assert.equal(SLOVAK_CASE_REFERENCE.A.question, "koho? čo?");
	assert.equal(SLOVAK_CASE_REFERENCE.L.question, "o kom? o čom?");
	assert.equal(SLOVAK_CASE_REFERENCE.I.question, "s kým? s čím?");

	assert.equal(caseReferenceFor("russian", "genitive")?.question, "кого? чего? откуда?");
	assert.ok(caseReferenceFor("russian", "prepositional")?.markers.includes("о / об / обо"));

	for (const courseCase of estonianCourse.cases ?? []) {
		const info = caseReferenceFor("estonian", courseCase.tag);
		assert.ok(info, `Estonian case ${courseCase.tag} should have reference metadata`);
		assert.ok(info.question.length > 0);
	}
	for (const courseCase of russianCourse.cases ?? []) {
		const info = caseReferenceFor("russian", courseCase.tag);
		assert.ok(info, `Russian case ${courseCase.tag} should have reference metadata`);
		assert.doesNotMatch(info.role, /\b(hard noun|soft stem|paradigm|declension pattern)\b|\bmen\b/i);
	}
	for (const info of Object.values(SLOVAK_CASE_REFERENCE)) {
		assert.doesNotMatch(info.role, /\b(hard noun|soft stem|paradigm|declension pattern)\b|\bmen\b/i);
	}
	assert.equal(caseReferenceFor("unknown-language", "genitive"), null);
});

test("pronounReferenceFor provides verified pronoun tables for Slovak, Russian, and Estonian", () => {
	const slovak = pronounReferenceFor("slovak");
	assert.ok(slovak);
	assert.equal(slovak.columns.length, 8);
	assert.equal(slovak.rows.length, 6);
	assert.equal(slovak.hasAfterPrepToggle, true);
	const slovakByCase = new Map(slovak.rows.map((row) => [row.caseTag, row]));
	assert.equal(slovakByCase.get("genitive")?.cells.on?.afterPrep, "neho");
	assert.equal(slovakByCase.get("accusative")?.cells.ona?.afterPrep, "ňu");
	assert.equal(slovakByCase.get("accusative")?.cells.oni?.afterPrep, "nich / ne");
	assert.equal(slovakByCase.get("instrumental")?.cells.on?.afterPrep, "ním");

	const russian = pronounReferenceFor("russian");
	assert.ok(russian);
	assert.equal(russian.columns.length, 8);
	assert.equal(russian.rows.length, 6);
	assert.equal(russian.hasAfterPrepToggle, true);
	const russianByCase = new Map(russian.rows.map((row) => [row.caseTag, row]));
	assert.equal(russianByCase.get("genitive")?.cells.on?.afterPrep, "него");
	assert.equal(russianByCase.get("dative")?.cells.ya?.prepExample, "ко мне");
	assert.equal(russianByCase.get("prepositional")?.cells.on?.afterPrep, "нём");
	assert.equal(russianByCase.get("instrumental")?.cells.reflexive?.afterPrep, "собой");

	const estonian = pronounReferenceFor("estonian");
	assert.ok(estonian);
	assert.equal(estonian.columns.length, 7);
	assert.equal(estonian.rows.length, 14);
	assert.equal(estonian.hasAfterPrepToggle, false);
	const estonianByCase = new Map(estonian.rows.map((row) => [row.caseTag, row]));
	assert.equal(estonianByCase.get("partitive")?.cells.mina?.all, "mind");
	assert.equal(estonianByCase.get("adessive")?.cells.mina?.all, "minul, mul");
	assert.equal(estonianByCase.get("comitative")?.cells.mina?.all, "minuga");
	assert.equal(estonianByCase.get("elative")?.cells.ise?.all, "endast, enesest");

	for (const ref of [slovak, russian, estonian]) {
		for (const note of ref.notes) {
			assert.doesNotMatch(
				`${note.title} ${note.body}`,
				/\b(hard noun|soft stem|paradigm|declension pattern)\b|\bmen\b/i,
			);
		}
	}
});

test("buildDeclensionTable slots noun forms across all Slovak noun patterns", () => {
	const cases: Array<{
		lemma: string;
		expected: Record<string, [string | null, string | null]>;
	}> = [
		{
			lemma: "brat",
			expected: {
				nominative: ["brat", "bratia"],
				genitive: ["brata", "bratov"],
				dative: ["bratovi", "bratom"],
				accusative: ["brata", "bratov"],
				locative: ["bratovi", "bratoch"],
				instrumental: ["bratom", "bratmi"],
			},
		},
		{
			lemma: "kolega",
			expected: {
				nominative: ["kolega", "kolegovia"],
				genitive: ["kolegu", "kolegov"],
				dative: ["kolegovi", "kolegom"],
				accusative: ["kolegu", "kolegov"],
				instrumental: ["kolegom", "kolegami"],
			},
		},
		{
			lemma: "človek",
			expected: {
				nominative: ["človek", "ľudia"],
				genitive: ["človeka", "ľudí"],
				dative: ["človeku", "ľuďom"],
				accusative: ["človeka", "ľudí"],
				locative: ["človeku", "ľuďoch"],
				instrumental: ["človekom", "ľuďmi"],
			},
		},
		{
			lemma: "stôl",
			expected: {
				nominative: ["stôl", "stoly"],
				genitive: ["stola", "stolov"],
				dative: ["stolu", "stolom"],
				accusative: ["stôl", "stoly"],
				locative: ["stole", "stoloch"],
				instrumental: ["stolom", "stolmi"],
			},
		},
		{
			lemma: "čaj",
			expected: {
				nominative: ["čaj", "čaje"],
				genitive: ["čaju", "čajov"],
				locative: ["čaji", "čajoch"],
				instrumental: ["čajom", "čajmi"],
			},
		},
		{
			lemma: "vietor",
			expected: {
				nominative: ["vietor", "vetry"],
				genitive: ["vetra", "vetrov"],
				locative: ["vetre", "vetroch"],
			},
		},
		{
			lemma: "žena",
			expected: {
				nominative: ["žena", "ženy"],
				genitive: ["ženy", "žien"],
				dative: ["žene", "ženám"],
				accusative: ["ženu", "ženy"],
				locative: ["žene", "ženách"],
				instrumental: ["ženou", "ženami"],
			},
		},
		{
			lemma: "ulica",
			expected: {
				nominative: ["ulica", "ulice"],
				genitive: ["ulice", null],
				dative: ["ulici", "uliciam"],
				accusative: ["ulicu", "ulice"],
				locative: ["ulici", "uliciach"],
				instrumental: ["ulicou", "ulicami"],
			},
		},
		{
			lemma: "noc",
			expected: {
				nominative: ["noc", "noci"],
				genitive: ["noci", "nocí"],
				dative: ["noci", "nociam"],
				accusative: ["noc", "noci"],
				locative: ["noci", "nociach"],
				instrumental: ["nocou", "nocami"],
			},
		},
		{
			lemma: "pieseň",
			expected: {
				nominative: ["pieseň", "piesne"],
				genitive: ["piesne", "piesní"],
				dative: ["piesni", "piesňam"],
				accusative: ["pieseň", "piesne"],
				locative: ["piesni", "piesňach"],
				instrumental: ["piesňou", "piesňami"],
			},
		},
		{
			lemma: "mesto",
			expected: {
				nominative: ["mesto", "mestá"],
				genitive: ["mesta", null],
				dative: ["mestu", "mestám"],
				accusative: ["mesto", "mestá"],
				locative: ["meste", "mestách"],
				instrumental: ["mestom", "mestami"],
			},
		},
		{
			lemma: "dieťa",
			expected: {
				nominative: ["dieťa", "deti"],
				genitive: ["dieťaťa", "detí"],
				dative: ["dieťaťu", "deťom"],
				locative: ["dieťati", "deťoch"],
				instrumental: ["dieťaťom", "deťmi"],
			},
		},
		{
			lemma: "múzeum",
			expected: {
				nominative: ["múzeum", "múzeá"],
				genitive: ["múzea", "múzeí"],
				locative: ["múzeu", "múzeách"],
			},
		},
	];

	for (const spec of cases) {
		const table = buildDeclensionTable(findWord(spec.lemma), { languageId: "slovak" });
		assert.equal(table.kind, "noun", `${spec.lemma} should build a noun table`);
		const byCase = new Map(table.rows.map((row) => [row.caseTag, row]));
		for (const [caseTag, [singular, plural]] of Object.entries(spec.expected)) {
			const row = byCase.get(caseTag);
			assert.ok(row, `${spec.lemma} missing row ${caseTag}`);
			assert.equal(row.singular, singular, `${spec.lemma} ${caseTag} singular`);
			assert.equal(row.plural, plural, `${spec.lemma} ${caseTag} plural`);
		}
	}
});

test("buildDeclensionTable builds case tables from Wiktionary formTags for Estonian, Russian, and any added language", () => {
	const estonianWord: LexiconEntry = {
		slug: "maja",
		lemma: "maja",
		en: "house",
		cat: "Nouns",
		pos: "noun",
		forms: ["maja", "majad", "majade", "majas", "majades", "majast", "majaga"],
		formTags: {
			maja: ["nominative singular", "genitive singular", "partitive singular"],
			majad: ["nominative plural"],
			majade: ["genitive plural"],
			majas: ["inessive singular"],
			majades: ["inessive plural"],
			majast: ["elative singular"],
			majaga: ["comitative singular"],
		},
		examples: [],
		related: [],
	};
	const estonianTable = buildDeclensionTable(estonianWord, { languageId: "estonian", course: estonianCourse });
	assert.equal(estonianTable.kind, "noun");
	assert.equal(estonianTable.source, "tags");
	const estonianByCase = new Map(estonianTable.rows.map((row) => [row.caseTag, row]));
	assert.equal(estonianByCase.get("nominative")?.native, "nimetav");
	assert.equal(estonianByCase.get("inessive")?.singular, "majas");
	assert.equal(estonianByCase.get("inessive")?.plural, "majades");
	assert.equal(estonianByCase.get("comitative")?.singular, "majaga");

	const russianWord: LexiconEntry = {
		slug: "kniga",
		lemma: "книга",
		en: "book",
		cat: "Nouns",
		pos: "noun",
		forms: ["книга", "книги", "книге", "книгу", "книгой", "книг", "книгах"],
		formTags: {
			книга: ["nominative singular"],
			книги: ["genitive singular", "nominative plural"],
			книге: ["dative singular", "prepositional singular"],
			книгу: ["accusative singular"],
			книгой: ["instrumental singular"],
			книг: ["genitive plural"],
			// Alphabetically sorted Wiktionary tags (as produced by language-build.ts) put "plural" before "prepositional".
			книгах: ["plural prepositional"],
		},
		examples: [],
		related: [],
	};
	const russianTable = buildDeclensionTable(russianWord, { languageId: "russian", course: russianCourse });
	assert.equal(russianTable.kind, "noun");
	assert.equal(russianTable.source, "tags");
	const russianByCase = new Map(russianTable.rows.map((row) => [row.caseTag, row]));
	assert.equal(russianByCase.get("prepositional")?.native, "предложный");
	assert.equal(russianByCase.get("prepositional")?.singular, "книге");
	assert.equal(russianByCase.get("prepositional")?.plural, "книгах");
	assert.equal(russianByCase.get("genitive")?.plural, "книг");

	const russianAdjective: LexiconEntry = {
		slug: "novyi",
		lemma: "новый",
		en: "new",
		cat: "Adjectives",
		pos: "adjective",
		forms: ["новая", "новое", "новые", "нового", "новой", "новых"],
		formTags: {
			новый: ["masculine nominative singular"],
			новая: ["feminine nominative singular"],
			новое: ["neuter nominative singular"],
			новые: ["nominative plural"],
			нового: ["genitive masculine singular", "genitive neuter singular"],
			новой: ["feminine genitive singular"],
			новых: ["genitive plural"],
		},
		examples: [],
		related: [],
	};
	const russianAdjTable = buildDeclensionTable(russianAdjective, { languageId: "russian", course: russianCourse });
	assert.equal(russianAdjTable.kind, "adjective");
	const adjByCase = new Map(russianAdjTable.rows.map((row) => [row.caseTag, row]));
	assert.equal(adjByCase.get("nominative")?.masculine, "новый");
	assert.equal(adjByCase.get("nominative")?.feminine, "новая");
	assert.equal(adjByCase.get("nominative")?.neuter, "новое");
	assert.equal(adjByCase.get("nominative")?.plural, "новые");
	assert.equal(adjByCase.get("genitive")?.masculine, "нового");
	assert.equal(adjByCase.get("genitive")?.feminine, "новой");
	assert.equal(adjByCase.get("genitive")?.plural, "новых");
});

test("buildLexiconPronounReference derives a pronoun table from formTags for any language without a curated table", () => {
	const entries: LexiconEntry[] = [
		{
			slug: "ich",
			lemma: "ich",
			en: "I",
			cat: "Pronouns",
			pos: "pronoun",
			rank: 1,
			formTags: { ich: ["nominative singular"], mich: ["accusative singular"], mir: ["dative singular"] },
			examples: [],
			related: [],
		},
		{
			slug: "du",
			lemma: "du",
			en: "you",
			cat: "Pronouns",
			pos: "pronoun",
			rank: 2,
			formTags: { du: ["nominative singular"], dich: ["accusative singular"], dir: ["dative singular"] },
			examples: [],
			related: [],
		},
		{
			slug: "er",
			lemma: "er",
			en: "he",
			cat: "Pronouns",
			pos: "pronoun",
			rank: 3,
			formTags: { er: ["nominative singular"], ihn: ["accusative singular"], ihm: ["dative singular"] },
			examples: [],
			related: [],
		},
	];
	const generated = buildLexiconPronounReference("german", "de", entries, null);
	assert.ok(generated);
	assert.equal(generated.columns.length, 3);
	const byCase = new Map(generated.rows.map((row) => [row.caseTag, row]));
	assert.equal(byCase.get("dative")?.cells.ich?.all, "mir");
	assert.equal(byCase.get("accusative")?.cells.er?.all, "ihn");
});

test("buildDeclensionTable never invents forms outside the dictionary entry", () => {
	for (const entry of lexicon.words) {
		const allowed = new Set<string>(
			[
				entry.sk,
				entry.lemma,
				...(entry.forms ?? []),
				...(entry.declension?.singular ?? []),
				...(entry.declension?.plural ?? []),
			].filter((item): item is string => !!item),
		);
		const table = buildDeclensionTable(entry, { languageId: "slovak" });
		if (table.kind === "noun") {
			for (const row of table.rows) {
				if (row.singular) assert.ok(allowed.has(row.singular), `${entry.sk}: unexpected singular ${row.singular}`);
				if (row.plural) assert.ok(allowed.has(row.plural), `${entry.sk}: unexpected plural ${row.plural}`);
			}
		} else if (table.kind === "adjective") {
			for (const row of table.rows) {
				for (const cell of [row.masculine, row.feminine, row.neuter, row.plural]) {
					if (!cell) continue;
					for (const part of cell.split(" / ")) {
						assert.ok(allowed.has(part), `${entry.sk}: unexpected adjective form ${part}`);
					}
				}
			}
		} else if (table.kind === "verb") {
			for (const tense of table.tenses) {
				for (const row of tense.rows) {
					if (row.singular) assert.ok(allowed.has(row.singular), `${entry.sk}: unexpected verb sg ${row.singular}`);
					if (row.plural) assert.ok(allowed.has(row.plural), `${entry.sk}: unexpected verb pl ${row.plural}`);
				}
			}
			if (table.pastGendered) {
				for (const cell of Object.values(table.pastGendered)) {
					if (cell) assert.ok(allowed.has(cell), `${entry.sk}: unexpected past form ${cell}`);
				}
			}
			if (table.imperative) {
				if (table.imperative.singular) assert.ok(allowed.has(table.imperative.singular));
				if (table.imperative.plural) assert.ok(allowed.has(table.imperative.plural));
			}
		}
	}
});

test("buildDeclensionTable builds verb conjugation tables for Slovak verbs and skips incomplete 6-form entries", () => {
	const hovor = buildDeclensionTable(findWord("hovoriť"), { languageId: "slovak" });
	assert.equal(hovor.kind, "verb");
	assert.equal(hovor.tenses.length, 1);
	assert.equal(hovor.tenses[0]?.label, "Present / future");
	assert.equal(hovor.tenses[0]?.rows[0]?.singular, "hovorím");
	assert.equal(hovor.tenses[0]?.rows[2]?.plural, "hovoria");
	assert.deepEqual(hovor.pastGendered, {
		masculine: "hovoril",
		feminine: "hovorila",
		neuter: "hovorilo",
		plural: "hovorili",
	});

	const zit = buildDeclensionTable(findWord("žiť"), { languageId: "slovak" });
	assert.equal(zit.kind, "verb");
	assert.deepEqual(zit.imperative, { singular: "ži", plural: "žite" });
	assert.equal(zit.pastGendered?.masculine, "žil");

	const byt = buildDeclensionTable(findWord("byť"), { languageId: "slovak" });
	assert.equal(byt.kind, "verb");
	assert.equal(byt.tenses.length, 2);
	assert.equal(byt.tenses[0]?.label, "Present");
	assert.equal(byt.tenses[1]?.label, "Future");
	assert.equal(byt.tenses[1]?.rows[0]?.singular, "budem");
	assert.equal(byt.pastGendered?.plural, "boli");

	const rozhodnut = buildDeclensionTable(findWord("rozhodnúť"), { languageId: "slovak" });
	assert.equal(rozhodnut.kind, "verb");
	assert.equal(rozhodnut.pastGendered?.masculine, "rozhodol");
	assert.deepEqual(rozhodnut.otherForms, ["rozhodnul", "rozhodnula"]);

	const malformed = buildDeclensionTable(findWord("dosiahnuť"), { languageId: "slovak" });
	assert.equal(malformed.kind, "forms");
});

test("buildDeclensionTable builds verb tables from Wiktionary formTags without leaking imperatives or participles", () => {
	const russianVerb = buildDeclensionTable(
		{
			lemma: "читать",
			pos: "verb",
			cat: "Verbs",
			forms: [
				"читаю",
				"читаешь",
				"читает",
				"читаем",
				"читаете",
				"читают",
				"читал",
				"читала",
				"читало",
				"читали",
				"читай",
				"читайте",
				"читающий",
			],
			formTags: {
				читаю: ["first-person indicative present singular"],
				читаешь: ["indicative present second-person singular"],
				читает: ["indicative present singular third-person"],
				читаем: ["first-person indicative plural present"],
				читаете: ["indicative plural present second-person"],
				читают: ["indicative plural present third-person"],
				читал: ["indicative masculine past singular"],
				читала: ["feminine indicative past singular"],
				читало: ["indicative neuter past singular"],
				читали: ["indicative past plural"],
				читай: ["imperative present second-person singular"],
				читайте: ["imperative plural present second-person"],
				читающий: ["active participle present"],
			},
		},
		{ languageId: "russian" },
	);
	assert.equal(russianVerb.kind, "verb");
	assert.equal(russianVerb.tenses.length, 1);
	assert.equal(russianVerb.tenses[0]?.rows[1]?.singular, "читаешь");
	assert.deepEqual(russianVerb.pastGendered, {
		masculine: "читал",
		feminine: "читала",
		neuter: "читало",
		plural: "читали",
	});
	assert.deepEqual(russianVerb.imperative, { singular: "читай", plural: "читайте" });
	assert.deepEqual(russianVerb.otherForms, ["читающий"]);

	const estonianVerb = buildDeclensionTable(
		{
			lemma: "olema",
			pos: "verb",
			cat: "Verbs",
			forms: ["olen", "oled", "on", "oleme", "olete", "olin", "olid", "oli", "olime", "olite", "ole", "olge"],
			formTags: {
				olen: ["first-person indicative present singular"],
				oled: ["indicative present second-person singular"],
				on: ["indicative present singular third-person", "indicative plural present third-person"],
				oleme: ["first-person indicative plural present"],
				olete: ["indicative plural present second-person"],
				olin: ["first-person indicative past singular"],
				olid: ["indicative past second-person singular", "indicative past plural third-person"],
				oli: ["indicative past singular third-person"],
				olime: ["first-person indicative past plural"],
				olite: ["indicative past plural second-person"],
				ole: ["imperative present second-person singular"],
				olge: ["imperative plural present second-person"],
			},
		},
		{ languageId: "estonian" },
	);
	assert.equal(estonianVerb.kind, "verb");
	assert.equal(estonianVerb.tenses.length, 2);
	assert.equal(estonianVerb.tenses[0]?.label, "Present");
	assert.equal(estonianVerb.tenses[1]?.label, "Past");
	assert.equal(estonianVerb.tenses[1]?.rows[0]?.singular, "olin");
	assert.equal(estonianVerb.tenses[1]?.rows[2]?.plural, "olid");
	assert.equal(estonianVerb.pastGendered, null);
	assert.deepEqual(estonianVerb.imperative, { singular: "ole", plural: "olge" });
});

test("lookupGrammarWords finds words by inflected form without accents and builds their tables", () => {
	const result = lookupGrammarWords({ query: "uliciach" });
	assert.ok(result.items.length > 0);
	assert.equal(result.items[0]?.lemma, "ulica");
	assert.equal(result.items[0]?.table.kind, "noun");

	const featured = lookupGrammarWords({});
	assert.equal(featured.items.length, 6);
	assert.equal(featured.items[0]?.lemma, "žena");
});
