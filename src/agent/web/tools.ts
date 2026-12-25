import { randomUUID } from "node:crypto";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import type { AgentTool } from "@earendil-works/pi-agent-core";
import { Type } from "typebox";
import { defineTool } from "../define-tool.ts";
import { withPdf } from "../pdf/document.ts";
import { outlineText, pdfTools } from "../pdf/tools.ts";
import { downloadPdf, readPage } from "./page.ts";

export interface SearchHit {
	title: string;
	url: string;
	snippet: string;
}

export type WebSearch = (query: string, count: number) => Promise<SearchHit[]>;

const DEFAULT_RESULTS = 5;
const OPEN_PDF_LIMIT_MS = 75_000;

const NO_SEARCH =
	"Web search is not set up: it needs a Context, Tavily or Brave key in Settings. Do not search again. Read addresses you already know, and say in your brief that search was missing.";

export interface WebToolOptions {
	webSearch?: () => WebSearch | null;
	downloads: string;
}

export function webTools({ webSearch, downloads }: WebToolOptions): AgentTool<any>[] {
	let openPdf: string | null = null;
	return [
		defineTool({
			name: "web_search",
			description: "Search the web. Returns titles, addresses and short extracts. One angle per call.",
			parameters: Type.Object({
				query: Type.String({ minLength: 1, description: "What to search for." }),
				count: Type.Optional(
					Type.Integer({ minimum: 1, maximum: 10, description: `How many results; ${DEFAULT_RESULTS} by default.` }),
				),
			}),
			run: async ({ query, count }) => {
				const search = webSearch?.();
				if (!search) return NO_SEARCH;
				const hits = await search(query, count ?? DEFAULT_RESULTS);
				if (hits.length === 0) return `Nothing was found for "${query}".`;
				return hits.map((hit) => `${hit.title}\n${hit.url}\n${hit.snippet}`).join("\n\n");
			},
		}),
		defineTool({
			name: "web_read",
			description: "Read the article on a web page as markdown.",
			parameters: Type.Object({ url: Type.String({ description: "The page's address." }) }),
			run: async ({ url }) => {
				const page = await readPage(url);
				return page.kind === "text" ? page.text : "This address is a PDF. Open it with web_open_pdf.";
			},
		}),
		defineTool({
			name: "web_open_pdf",
			description:
				"Download a PDF and open it. The pdf_ tools then read the PDF opened last. Returns its pages with the amount of text on each.",
			parameters: Type.Object({ url: Type.String({ description: "The PDF's address." }) }),
			inOrder: true,
			limitMs: OPEN_PDF_LIMIT_MS,
			run: async ({ url }) => {
				const file = path.join(/*turbopackIgnore: true*/ downloads, `${randomUUID()}.pdf`);
				await fs.writeFile(file, await downloadPdf(url));
				const outline = await withPdf(file, (pdf) => pdf.outline());
				openPdf = file;
				return outlineText(outline);
			},
		}),
		...pdfTools({ file: () => openPdf, pages: { read: new Set(), consulted: new Set() } }),
	];
}
