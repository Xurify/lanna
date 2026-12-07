import assert from "node:assert/strict";
import { describe, it } from "node:test";
import * as core from "../src/core/reading.ts";
import type { StoryRecord } from "../src/core/reading.ts";
import * as readImport from "../src/server/read-import.ts";
import { ruleIssues } from "../src/server/reading.ts";

function makeWords(count: number, prefix = "slovo"): string {
	const words: string[] = [];
	for (let i = 0; i < count; i++) {
		words.push(`${prefix}${i}`);
	}
	return words.join(" ");
}

function makeParagraphs(paragraphCount: number, wordsPerParagraph: number): string {
	const paras: string[] = [];
	for (let i = 0; i < paragraphCount; i++) {
		paras.push(makeWords(wordsPerParagraph, `para${i}w`));
	}
	return paras.join("\n\n");
}

const RETOLD_DRAFT = {
	title: "Prerozprávaný článok",
	sentences: [
		{ sk: "Toto je prvá veta prvého odseku.", en: "This is the first sentence of paragraph 1.", p: true },
		{ sk: "Toto je druhá veta prvého odseku.", en: "This is the second sentence of paragraph 1." },
		{ sk: "Toto je prvá veta druhého odseku.", en: "This is the first sentence of paragraph 2.", p: true },
	],
	newWords: [{ sk: "odsek", en: "paragraph" }],
	questions: [
		{ q: "O čom hovorí článok?", options: ["O odsekoch", "O mestách", "O káve"], answer: 0 },
		{ q: "Koľko odsekov tu je?", options: ["Jeden", "Dva", "Tri"], answer: 1 },
		{ q: "Aká je prvá veta?", options: ["Prvá", "Druhá", "Tretia"], answer: 0 },
	],
	recap: "Článok hovorí o dvoch odsekoch v texte.",
};

const ARTICLE_PAGE = `<!DOCTYPE html>
<html>
<head><title>Nová cyklotrasa | Mestské noviny</title></head>
<body>
	<header><nav><a href="/">Domov</a> <a href="/sport">Šport</a></nav></header>
	<article>
		<h1>Nová cyklotrasa</h1>
		<p>Bratislava   otvorila novú cyklotrasu cez celé mesto. Trasa spája centrum s okrajom mesta a vedie popri rieke.</p>
		<p>Primátor povedal, že projekt stál menej, ako sa pôvodne čakalo, a že ďalšia trasa príde budúci rok.</p>
		<ul><li><p>Dĺžka trasy je dvanásť kilometrov.</p></li><li>Otvorená je každý deň.</li></ul>
		<p>Ľudia z okolia hovoria, že do práce teraz chodia na bicykli a cesta im trvá kratšie ako autom.</p>
	</article>
	<footer>Copyright 2026 Mestské noviny</footer>
</body>
</html>`;

describe("cleanPastedText", () => {
	it("drops invisible characters that mail clients add", () => {
		assert.equal(readImport.cleanPastedText("Slovo​ s﻿ neviditeľným­ znakom."), "Slovo s neviditeľným znakom.");
	});

	it("joins hard-wrapped lines into paragraphs when blank lines separate them", () => {
		assert.equal(
			readImport.cleanPastedText("Prvý riadok\r\npokračuje tu.\r\n\r\n\r\nDruhý   odsek."),
			"Prvý riadok pokračuje tu.\n\nDruhý odsek.",
		);
	});

	it("reads each line as a paragraph when the text has no blank line", () => {
		assert.equal(readImport.cleanPastedText("Prvý odsek.\nDruhý odsek."), "Prvý odsek.\n\nDruhý odsek.");
	});

	it("drops lines that are only a link", () => {
		assert.equal(
			readImport.cleanPastedText("Text.\n\nhttps://example.com/unsubscribe\n\nĎalší text."),
			"Text.\n\nĎalší text.",
		);
	});
});

describe("extractArticle", () => {
	it("keeps the article's paragraphs and list items once each, without the page around them", () => {
		const article = readImport.extractArticle(ARTICLE_PAGE);
		assert.ok(article);
		assert.match(article.title, /cyklotrasa/);
		const paragraphs = article.text.split("\n\n");
		assert.ok(
			paragraphs.includes(
				"Bratislava otvorila novú cyklotrasu cez celé mesto. Trasa spája centrum s okrajom mesta a vedie popri rieke.",
			),
		);
		assert.equal(paragraphs.filter((p) => p === "Dĺžka trasy je dvanásť kilometrov.").length, 1);
		assert.ok(paragraphs.includes("Otvorená je každý deň."));
		assert.doesNotMatch(article.text, /Domov|Copyright/);
	});

	it("is null for a page with no article in it", () => {
		assert.equal(readImport.extractArticle("<html><body><nav><a href='/'>Home</a></nav></body></html>"), null);
	});
});

describe("splitIntoSections", () => {
	it("keeps a short text as one section", () => {
		const text = makeParagraphs(2, 50);
		assert.deepEqual(core.splitIntoSections(text, "A1"), [text]);
	});

	it("cuts at paragraph ends and keeps every paragraph in order", () => {
		const paragraphs = [makeWords(100, "a"), makeWords(100, "b"), makeWords(100, "c"), makeWords(100, "d")];
		const sections = core.splitIntoSections(paragraphs.join("\n\n"), "A1");
		assert.deepEqual(sections, [`${paragraphs[0]}\n\n${paragraphs[1]}`, `${paragraphs[2]}\n\n${paragraphs[3]}`]);
	});

	it("joins a short last section to the one before it", () => {
		const paragraphs = [makeWords(240, "a"), makeWords(240, "b"), makeWords(60, "c")];
		const sections = core.splitIntoSections(paragraphs.join("\n\n"), "A1");
		assert.equal(sections.length, 2);
		assert.ok(sections[1]!.endsWith(paragraphs[2]!));
	});

	it("makes at most eight parts of a long text and drops nothing", () => {
		const text = makeParagraphs(15, 350);
		const sections = core.splitIntoSections(text, "A1");
		assert.equal(sections.length, core.MAX_SOURCE_PARTS);
		assert.equal(sections.join("\n\n"), text);
	});

	it("cuts one very long paragraph at sentence ends", () => {
		const sentence = (i: number) => `${makeWords(49, `s${i}w`)} koniec.`;
		const paragraph = Array.from({ length: 12 }, (_, i) => sentence(i)).join(" ");
		const sections = core.splitIntoSections(paragraph, "A1");
		assert.ok(sections.length > 1);
		for (const section of sections) assert.match(section, /koniec\.$/);
		assert.equal(sections.join(" ").replace(/\n\n/g, " "), paragraph);
	});

	it("cuts smaller parts for a text that is not simplified, and larger ones a level up", () => {
		const text = makeParagraphs(24, 50);
		assert.ok(core.splitIntoSections(text, "A1", "full").length > core.splitIntoSections(text, "A1").length);
		assert.ok(core.splitIntoSections(text, "A1", "harder").length <= core.splitIntoSections(text, "A1").length);
	});
});

describe("a part's place and size", () => {
	it("names a part's story after its text and number", () => {
		assert.equal(core.ownStoryId("src-clanok-1a2b3c4d", 4), "src-clanok-1a2b3c4d-p04");
	});

	it("calls a version shorter when its parts hold much more than a part's worth", () => {
		assert.equal(core.sourceIsShortened(1000, 4, "A1"), false);
		assert.equal(core.sourceIsShortened(4000, 8, "A1"), true);
		assert.equal(core.sourceIsShortened(4000, 8, "A1", "full"), false);
	});
});

describe("ruleIssues", () => {
	it("flags Slovak preposition vocalization errors on assembled sentences", () => {
		assert.equal(ruleIssues({ sentences: [{ sk: "Idem do mesta s sestrou.", en: "", tokens: [] }] }).length, 1);
	});
});

describe("parseStoryDraft", () => {
	it("keeps the paragraph marks", () => {
		const draft = core.parseStoryDraft(JSON.stringify(RETOLD_DRAFT));
		assert.deepEqual(
			draft.sentences.map((s) => s.p ?? false),
			[true, false, true],
		);
	});
});

describe("picker prioritization for own texts", () => {
	it("prioritizes own story over standard shelf stories", () => {
		const ownStory: StoryRecord = {
			id: "own-source-1",
			lang: "sk",
			series: "own",
			episode: 1,
			title: "Vlastný článok",
			level: "B1",
			theme: "own",
			chapter: "own",
			genre: "own",
			createdAt: "2026-11-01T10:00:00Z",
			wordCount: 200,
			coverage: 0.95,
			newWords: [],
			sentences: [],
			questions: [],
			recap: "",
			drafts: 1,
			usage: { model: "faux", steps: [] },
			source: { id: "own-source", title: "Vlastný článok", part: 1, parts: 2 },
		};

		const standardStory: StoryRecord = {
			id: "standard-1",
			lang: "sk",
			series: "robo",
			episode: 1,
			title: "Bežný príbeh",
			level: "B1",
			theme: "t",
			chapter: "ch1",
			createdAt: "2026-10-01T10:00:00Z",
			wordCount: 200,
			coverage: 0.95,
			newWords: [],
			sentences: [],
			questions: [],
			recap: "",
			drafts: 1,
			usage: { model: "faux", steps: [] },
		};

		const pick = core.pickStory([standardStory, ownStory], {
			level: "B1",
			known: new Set(),
			recentGenres: [],
			recentTopics: [],
		});

		assert.equal(pick?.story.id, "own-source-1");
	});

	it("prioritizes in-progress Part 2+ over Part 1 of a new source", () => {
		const partOne: StoryRecord = {
			id: "source-a-1",
			lang: "sk",
			series: "own",
			episode: 1,
			title: "Nový zdroj",
			level: "B1",
			theme: "own",
			chapter: "own",
			genre: "own",
			createdAt: "2026-11-02T10:00:00Z",
			wordCount: 200,
			coverage: 0.95,
			newWords: [],
			sentences: [],
			questions: [],
			recap: "",
			drafts: 1,
			usage: { model: "faux", steps: [] },
			source: { id: "source-a", title: "Nový zdroj", part: 1, parts: 3 },
		};

		const partTwo: StoryRecord = {
			id: "source-b-2",
			lang: "sk",
			series: "own",
			episode: 2,
			title: "Rozčítaný zdroj",
			level: "B1",
			theme: "own",
			chapter: "own",
			genre: "own",
			createdAt: "2026-11-01T10:00:00Z",
			wordCount: 200,
			coverage: 0.95,
			newWords: [],
			sentences: [],
			questions: [],
			recap: "",
			drafts: 1,
			usage: { model: "faux", steps: [] },
			source: { id: "source-b", title: "Rozčítaný zdroj", part: 2, parts: 3 },
		};

		const pick = core.pickStory([partOne, partTwo], {
			level: "B1",
			known: new Set(),
			recentGenres: [],
			recentTopics: [],
		});

		assert.equal(pick?.story.id, "source-b-2");
	});
});
