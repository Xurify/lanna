import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";
import { describe, it } from "node:test";
import { crc32, deflateSync, inflateSync } from "node:zlib";
import { pagesIn, STANDARD_FONTS, withPdf } from "../src/agent/pdf/document.ts";
import { withOneImageChunk } from "../src/agent/pdf/png.ts";

const SAMPLE = path.join(import.meta.dirname, "fixtures", "sample-3page.pdf");
const SIGNATURE = Buffer.from("89504e470d0a1a0a", "hex");

function chunk(type: string, data: Buffer): Buffer {
	const body = Buffer.concat([Buffer.from(type, "latin1"), data]);
	const [length, checksum] = [Buffer.alloc(4), Buffer.alloc(4)];
	length.writeUInt32BE(data.length);
	checksum.writeUInt32BE(crc32(body));
	return Buffer.concat([length, body, checksum]);
}

function chunksOf(png: Buffer): { type: string; data: Buffer }[] {
	const chunks = [];
	for (let at = SIGNATURE.length; at < png.length;) {
		const length = png.readUInt32BE(at);
		chunks.push({ type: png.toString("latin1", at + 4, at + 8), data: png.subarray(at + 8, at + 8 + length) });
		at += length + 12;
	}
	return chunks;
}

describe("a page range", () => {
	it("reads lists, spans and all, and leaves out pages the document lacks", () => {
		assert.deepEqual(pagesIn("all", 3), [1, 2, 3]);
		assert.deepEqual(pagesIn("2-9", 3), [2, 3]);
		assert.deepEqual(pagesIn(" 3 , 1, 1,8", 3), [1, 3]);
		assert.deepEqual(pagesIn("0-2", 3), []);
		assert.deepEqual(pagesIn("intro", 3), []);
	});
});

describe("an open PDF", () => {
	it("outlines every page with its amount of text and images", async () => {
		const outline = await withPdf(SAMPLE, (pdf) => pdf.outline());
		assert.deepEqual(
			outline.map(({ page, images }) => [page, images]),
			[
				[1, 0],
				[2, 0],
				[3, 0],
			],
		);
		assert.ok(outline.every((page) => page.characters > 0));
	});

	it("gives the text of the asked pages only, headed by page", async () => {
		const text = await withPdf(SAMPLE, (pdf) => pdf.text([1, 3]));
		assert.match(text, /^--- Page 1 ---\n[\s\S]*Calculus[\s\S]*--- Page 3 ---\n[\s\S]*Chemistry/);
		assert.ok(!text.includes("--- Page 2 ---"));
	});

	it("finds a word with its page, line and the lines around it", async () => {
		const matches = await withPdf(SAMPLE, (pdf) => pdf.find(/force/i));
		assert.equal(matches.length, 1);
		assert.equal(matches[0]!.page, 2);
		assert.match(matches[0]!.excerpt, /^> .*force/im);
	});

	it("paints pages at the asked resolution as single-chunk PNGs", async () => {
		const sizes = await withPdf(SAMPLE, async (pdf) => {
			const [small, large] = [await pdf.paint([1], 72), await pdf.paint([1], 144)];
			return [small[0]!.png, large[0]!.png].map((png) => {
				assert.equal(chunksOf(png).filter((part) => part.type === "IDAT").length, 1);
				return png.readUInt32BE(16);
			});
		});
		assert.ok(Math.abs(sizes[1]! - 2 * sizes[0]!) <= 2, `${sizes}`);
	});

	it("rejects a file that is not a PDF", async () => {
		await assert.rejects(withPdf(path.join(path.dirname(SAMPLE), "not-a-pdf.txt"), async () => "opened"));
	});

	it("points pdf.js at the installed fonts with the slash it needs", () => {
		assert.ok(STANDARD_FONTS.endsWith("/"));
		assert.ok(fs.statSync(STANDARD_FONTS).isDirectory());
	});
});

describe("a PNG whose image is split over chunks", () => {
	const pixels = Buffer.alloc(4 * 13, 0xff);
	const compressed = deflateSync(pixels);
	const header = chunk("IHDR", Buffer.from("00000004000000040802000000", "hex"));
	const end = chunk("IEND", Buffer.alloc(0));
	const whole = Buffer.concat([SIGNATURE, header, chunk("IDAT", compressed), end]);

	it("is joined into the same image", () => {
		const halves = [compressed.subarray(0, 5), compressed.subarray(5)].map((part) => chunk("IDAT", part));
		const joined = withOneImageChunk(Buffer.concat([SIGNATURE, header, ...halves, end]));
		assert.deepEqual(joined, whole);
		assert.deepEqual(inflateSync(chunksOf(joined)[1]!.data), pixels);
	});

	it("is left alone when it has one chunk or is not a PNG", () => {
		assert.equal(withOneImageChunk(whole), whole);
		const text = Buffer.from("not a picture");
		assert.equal(withOneImageChunk(text), text);
	});
});
