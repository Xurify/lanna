import type { AgentTool } from "@earendil-works/pi-agent-core";
import { Type } from "typebox";
import { defineTool } from "../define-tool.ts";
import { pagesIn, withPdf, type PageOutline, type PaintedPage, type PdfDocument } from "./document.ts";

const TEXT_LIMIT = 24_000;
const MATCH_LIMIT = 40;
const PAGES_PER_LOOK = 6;
const SCAN_CHARACTERS = 40;
const DEFAULT_DPI = 150;

export type PagePainter = (file: string, pages: number[], dpi: number) => Promise<PaintedPage[]>;

export interface PageLog {
	read: Set<number>;
	consulted: Set<number>;
}

interface PdfToolOptions {
	file: () => string | null;
	pages: PageLog;
	paint?: PagePainter;
	onActivity?: (line: string) => void;
}

const pageRange = Type.String({ description: "Pages: 'all', '3', '1-5' or '1,3,7'." });

const paintPages: PagePainter = (file, pages, dpi) => withPdf(file, (pdf) => pdf.paint(pages, dpi));

export function hasLittleText(page: PageOutline): boolean {
	return page.characters < SCAN_CHARACTERS;
}

export function outlineText(pages: readonly PageOutline[]): string {
	return [
		`Pages: ${pages.length}`,
		...pages.map((page) => {
			const images = page.images ? `, ${page.images} image${page.images === 1 ? "" : "s"}` : "";
			const scan = hasLittleText(page) ? ", probably a scan: look at it" : "";
			return `p. ${page.page}: ${page.characters} characters${images}${scan}`;
		}),
	].join("\n");
}

function searchPattern(query: string, literal: boolean): RegExp {
	try {
		return new RegExp(literal ? query.replace(/[\\^$.*+?()[\]{}|]/g, "\\$&") : query, "i");
	} catch {
		throw new Error(`"${query}" is not a valid pattern. Pass literal: true to search for it as written.`);
	}
}

export function pdfTools(options: PdfToolOptions): AgentTool<any>[] {
	const open = <T>(work: (pdf: PdfDocument) => Promise<T>): Promise<T> => {
		const file = options.file();
		if (!file) throw new Error("No PDF is open yet.");
		return withPdf(file, work);
	};
	const wanted = (range: string, pageCount: number) => {
		const pages = pagesIn(range, pageCount);
		if (pages.length === 0) throw new Error(`"${range}" matches no page. The document has ${pageCount}.`);
		return pages;
	};
	const markRead = (pages: readonly number[]) => {
		for (const page of pages) {
			options.pages.read.add(page);
			options.pages.consulted.add(page);
		}
	};

	return [
		defineTool({
			name: "pdf_outline",
			description: "How many pages the PDF has, with the amount of text and the images on each. Call it first.",
			parameters: Type.Object({}),
			run: () => {
				options.onActivity?.("Opening the PDF");
				return open(async (pdf) => outlineText(await pdf.outline()));
			},
		}),
		defineTool({
			name: "pdf_text",
			description: "The text of the pages you name. In a long document, name only the pages you need.",
			parameters: Type.Object({ pages: pageRange }),
			run: ({ pages: range }) =>
				open(async (pdf) => {
					const pages = wanted(range, pdf.pageCount);
					options.onActivity?.(`Reading pages ${range}`);
					const text = await pdf.text(pages);
					markRead(pages);
					return text.length <= TEXT_LIMIT
						? text
						: `${text.slice(0, TEXT_LIMIT)}\n\n[Cut at ${TEXT_LIMIT} characters. Ask for fewer pages.]`;
				}),
		}),
		defineTool({
			name: "pdf_find",
			description: "Find words or a pattern in the PDF, ignoring case. Returns each place with the lines around it.",
			parameters: Type.Object({
				query: Type.String({ minLength: 1, description: "Words or a regular expression." }),
				literal: Type.Optional(Type.Boolean({ description: "True to search for the query exactly as written." })),
			}),
			run: ({ query, literal }) =>
				open(async (pdf) => {
					options.onActivity?.(`Searching the PDF for "${query}"`);
					const matches = await pdf.find(searchPattern(query, literal === true));
					if (matches.length === 0) return `Nothing in the PDF matches "${query}".`;
					for (const match of matches) options.pages.consulted.add(match.page);
					const shown = matches
						.slice(0, MATCH_LIMIT)
						.map((match) => `p. ${match.page}, line ${match.line}\n${match.excerpt}`);
					const rest = matches.length - shown.length;
					return [...shown, ...(rest > 0 ? [`[${rest} more. Search for something narrower.]`] : [])].join("\n\n");
				}),
		}),
		defineTool({
			name: "pdf_look",
			description: `See up to ${PAGES_PER_LOOK} pages as pictures, for scans, tables, layout and letters the text got wrong.`,
			parameters: Type.Object({
				pages: pageRange,
				dpi: Type.Optional(
					Type.Integer({ minimum: 72, maximum: 300, description: `Default ${DEFAULT_DPI}; 200 for small print.` }),
				),
			}),
			run: async ({ pages: range, dpi = DEFAULT_DPI }) => {
				const pageCount = await open(async (pdf) => pdf.pageCount);
				const pages = wanted(range, pageCount).slice(0, PAGES_PER_LOOK);
				options.onActivity?.(`Looking at ${pages.length === 1 ? "page" : "pages"} ${pages.join(", ")}`);
				const painted = await (options.paint ?? paintPages)(options.file()!, pages, dpi);
				markRead(painted.map((page) => page.page));
				return {
					text: `Pages ${painted.map((page) => page.page).join(", ")}, in order. Check accents, tables and layout.`,
					images: painted.map((page) => ({ data: page.png.toString("base64"), mimeType: "image/png" })),
				};
			},
		}),
	];
}
