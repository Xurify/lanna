import * as fs from "node:fs/promises";
import * as path from "node:path";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { PATHS } from "../../../config.ts";
import { withOneImageChunk } from "./png.ts";

const PDF_POINTS_PER_INCH = 72;

export interface PageOutline {
	page: number;
	characters: number;
	images: number;
}

export interface PageMatch {
	page: number;
	line: number;
	excerpt: string;
}

export interface PaintedPage {
	page: number;
	png: Buffer;
}

export interface PdfDocument {
	pageCount: number;
	outline: () => Promise<PageOutline[]>;
	text: (pages: readonly number[]) => Promise<string>;
	find: (pattern: RegExp, linesAround?: number) => Promise<PageMatch[]>;
	paint: (pages: readonly number[], dpi: number) => Promise<PaintedPage[]>;
}

// pdf.js requires this path to end in a forward slash, on Windows too.
export const STANDARD_FONTS = `${path.join(PATHS.root, "node_modules", "pdfjs-dist", "standard_fonts")}/`;

export function pagesIn(range: string, pageCount: number): number[] {
	if (range.trim().toLowerCase() === "all") return Array.from({ length: pageCount }, (_, index) => index + 1);
	const pages = new Set<number>();
	for (const part of range.split(",")) {
		const [first, last = first] = part.split("-").map((bound) => Number.parseInt(bound, 10));
		if (!first || !last) continue;
		for (let page = Math.max(1, first); page <= Math.min(last, pageCount); page++) pages.add(page);
	}
	return [...pages].sort((left, right) => left - right);
}

async function pageText(document: PDFDocumentProxy, page: number): Promise<string> {
	const { items } = await (await document.getPage(page)).getTextContent();
	// pdf.js marks the last item of a printed line with hasEOL instead of adding a line break.
	return items.map((item) => ("str" in item ? item.str + (item.hasEOL ? "\n" : "") : "")).join("");
}

function excerptAround(lines: readonly string[], index: number, linesAround: number): string {
	const start = Math.max(0, index - linesAround);
	return lines
		.slice(start, index + linesAround + 1)
		.map((line, offset) => `${start + offset === index ? ">" : " "} ${line}`)
		.join("\n");
}

function describe(document: PDFDocumentProxy, paintImage: number): PdfDocument {
	const everyPage = pagesIn("all", document.numPages);
	return {
		pageCount: document.numPages,
		outline: async () => {
			const pages: PageOutline[] = [];
			for (const page of everyPage) {
				const { fnArray } = await (await document.getPage(page)).getOperatorList();
				const images = fnArray.filter((operator) => operator === paintImage).length;
				pages.push({ page, characters: (await pageText(document, page)).length, images });
			}
			return pages;
		},
		text: async (pages) => {
			const parts: string[] = [];
			for (const page of pages) parts.push(`--- Page ${page} ---\n${await pageText(document, page)}`);
			return parts.join("\n");
		},
		find: async (pattern, linesAround = 3) => {
			const matches: PageMatch[] = [];
			for (const page of everyPage) {
				const lines = (await pageText(document, page)).split("\n");
				lines.forEach((line, index) => {
					if (pattern.test(line))
						matches.push({ page, line: index + 1, excerpt: excerptAround(lines, index, linesAround) });
				});
			}
			return matches;
		},
		paint: async (pages, dpi) => {
			const { createCanvas } = await import("@napi-rs/canvas");
			const painted: PaintedPage[] = [];
			for (const page of pages) {
				const source = await document.getPage(page);
				const viewport = source.getViewport({ scale: dpi / PDF_POINTS_PER_INCH });
				// @napi-rs/canvas implements the DOM canvas API without sharing its types.
				const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
				await source.render({ canvas: canvas as unknown as HTMLCanvasElement, viewport }).promise;
				painted.push({ page, png: withOneImageChunk(canvas.toBuffer("image/png")) });
			}
			return painted;
		},
	};
}

export async function withPdf<T>(file: string, work: (pdf: PdfDocument) => Promise<T>): Promise<T> {
	const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
	const loading = pdfjs.getDocument({
		data: new Uint8Array(await fs.readFile(/*turbopackIgnore: true*/ file)),
		standardFontDataUrl: STANDARD_FONTS,
		// pdf.js warns once per page of a scanned document at its default verbosity.
		verbosity: 0,
	});
	try {
		return await work(describe(await loading.promise, pdfjs.OPS.paintImageXObject));
	} finally {
		await loading.destroy();
	}
}
