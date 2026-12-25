import * as fs from "node:fs/promises";
import * as path from "node:path";
import { Type } from "typebox";
import { defineTool, type ToolReply } from "../define-tool.ts";
import { withPdf } from "../pdf/document.ts";
import { hasLittleText } from "../pdf/tools.ts";
import { resolveSentFile } from "./sent-files.ts";

const PDF_PAGES_IN_CHAT = 10;
const TEXT_LIMIT = 48_000;

const IMAGE_TYPES: Record<string, string> = {
	".bmp": "image/bmp",
	".gif": "image/gif",
	".jpeg": "image/jpeg",
	".jpg": "image/jpeg",
	".png": "image/png",
	".webp": "image/webp",
};

function pageList(pages: readonly number[]): string {
	return `${pages.length === 1 ? "page" : "pages"} ${pages.join(", ")}`;
}

async function readPdfInChat(file: string): Promise<string> {
	const name = path.basename(file);
	return withPdf(file, async (pdf) => {
		if (pdf.pageCount > PDF_PAGES_IN_CHAT)
			return `${name} has ${pdf.pageCount} pages, too many to read here. Call pdf with this path and your question.`;
		const outline = await pdf.outline();
		const scans = outline.filter(hasLittleText).map((page) => page.page);
		if (scans.length > 0)
			return `${name} has little or no text on ${pageList(scans)}, so it is probably scanned. Call pdf with this path and your question.`;
		const text = await pdf.text(outline.map((page) => page.page));
		return `${name}, ${pageList(outline.map((page) => page.page))}. Cite each claim as (p. N) and copy forms exactly as printed. If accents look broken, call pdf to look at the page.\n\n${text}`;
	});
}

function textFrom(text: string, firstLine: number): string {
	const lines = text.split("\n");
	if (firstLine > lines.length)
		throw new Error(`The file has ${lines.length} lines, so there is no line ${firstLine}.`);
	const rest = lines.slice(firstLine - 1);
	let taken = 0;
	let size = 0;
	while (taken < rest.length && size + rest[taken]!.length < TEXT_LIMIT) size += rest[taken++]!.length + 1;
	if (taken === rest.length) return rest.join("\n");
	const shown = rest.slice(0, Math.max(taken, 1)).join("\n").slice(0, TEXT_LIMIT);
	return `${shown}\n\n[The file has ${lines.length} lines. Read on with from_line: ${firstLine + Math.max(taken, 1)}.]`;
}

export const readTool = defineTool({
	name: "read",
	description: `Open a file the learner sent with the PDF or Image button; its path is in their message. Nothing else on their computer can be opened. Shows a picture, a text file, or a PDF of up to ${PDF_PAGES_IN_CHAT} pages with real text, marked "--- Page N ---". For a longer or scanned PDF it tells you to use pdf.`,
	parameters: Type.Object({
		path: Type.String({ minLength: 1, description: "The path in the learner's message." }),
		from_line: Type.Optional(
			Type.Integer({ minimum: 1, description: "For a long text file, the line to continue from." }),
		),
	}),
	run: async ({ path: requested, from_line: firstLine = 1 }): Promise<string | ToolReply> => {
		const file = await resolveSentFile(requested);
		const extension = path.extname(file).toLowerCase();
		if (extension === ".pdf") return readPdfInChat(file);
		const bytes = await fs.readFile(/*turbopackIgnore: true*/ file);
		const mimeType = IMAGE_TYPES[extension];
		if (!mimeType) return textFrom(bytes.toString("utf-8"), firstLine);
		return { text: `The picture ${path.basename(file)}.`, images: [{ data: bytes.toString("base64"), mimeType }] };
	},
});
