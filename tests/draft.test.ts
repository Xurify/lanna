import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { attachedPdfLine, joinDraft, splitDraft } from "../src/core/attached-pdf.ts";
import { TITLE_MAX_CHARS, titleFromPrompt } from "../src/core/title.ts";

const pdf = { name: "Lekcia 3 – lokál.pdf", pages: 2, path: "C:/data/sources/Lekcia-3-0a1b2c.pdf" };
const image = { name: "sign.png", path: "/data/sources/sign-0a1b2c.png" };

describe("a chat's title", () => {
	it("is the question on one line, cut after a whole word", () => {
		assert.equal(titleFromPrompt("Ten muž,\nalebo\ttento muž?"), "Ten muž, alebo tento muž?");
		const word = "slovo ";
		assert.equal(titleFromPrompt(word.repeat(20)), `${word.repeat(12).trim()}…`);
	});

	it("cuts inside a word only when the word itself is too long", () => {
		const full = "a".repeat(TITLE_MAX_CHARS);
		assert.equal(titleFromPrompt(full), full);
		assert.equal(titleFromPrompt(`${full} b`), `${full}…`);
		assert.equal(titleFromPrompt(`${full}bbb`), `${full}…`);
	});

	it("names the file when the learner wrote nothing beside it, never its path", () => {
		assert.equal(titleFromPrompt(attachedPdfLine(pdf)), "PDF: Lekcia 3 – lokál.pdf");
		assert.equal(titleFromPrompt(joinDraft([], "", [image])), "Image: sign.png");
		assert.equal(titleFromPrompt(joinDraft([pdf], "When do I use the locative?")), "When do I use the locative?");
	});
});

describe("a draft with attachments", () => {
	it("keeps the files apart from every character the learner typed", () => {
		for (const parts of [
			{ pdfs: [pdf], images: [image], rest: "When do I " },
			{ pdfs: [], images: [image], rest: "What does it say?" },
			{ pdfs: [], images: [], rest: "No file here." },
		])
			assert.deepEqual(splitDraft(joinDraft(parts.pdfs, parts.rest, parts.images)), parts);
	});
});
