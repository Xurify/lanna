import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { findInPieces, type TextPiece } from "../src/core/find-in-chat.ts";

const page: TextPiece[] = [
	{ text: "Táto ", line: 0 },
	{ text: "kniha", line: 0 },
	{ text: " je nová.", line: 0 },
	{ text: "Tato je preklep.", line: 1 },
];
const foundWords = (query: string) =>
	findInPieces(page, query).map(({ from, to }) =>
		page
			.slice(from.piece, to.piece + 1)
			.map(({ text }, index, pieces) =>
				text.slice(index === 0 ? from.offset : 0, index === pieces.length - 1 ? to.offset : undefined),
			)
			.join(""),
	);

describe("finding words on a chat page", () => {
	it("matches with or without accents and capitals", () => {
		assert.deepEqual(foundWords("tato"), ["Táto", "Tato"]);
		assert.deepEqual(foundWords("NOVÁ"), ["nová"]);
	});

	it("matches across bold and links, but not across paragraphs", () => {
		assert.deepEqual(foundWords("táto kniha je"), ["Táto kniha je"]);
		assert.deepEqual(foundWords("nová. tato"), []);
	});

	it("finds nothing for an empty search", () => {
		assert.deepEqual(foundWords("  "), []);
	});
});
