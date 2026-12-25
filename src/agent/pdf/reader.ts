import type { Usage } from "@earendil-works/pi-ai";
import type { PdfResult } from "../../core/contracts.ts";
import { askModel } from "../ask-model.ts";
import type { PiEngine } from "../models.ts";
import { resolveSentFile } from "../tools/sent-files.ts";
import { withPdf } from "./document.ts";
import { pdfTools, type PageLog, type PagePainter } from "./tools.ts";

const READING_TURNS = 14;
const SECOND_TRY_TURNS = 6;

const INSTRUCTIONS = `You read one PDF for a language tutor. A learner sent it: a grammar handout, textbook pages, a word list, a phrase sheet or a text to read. You get the tutor's question and nothing else about the lesson.

How to read:
- Start with pdf_outline.
- Up to 10 pages: read them all. 11 to 40: read the pages that look relevant. Longer: use pdf_find first and read the pages it names.
- Use pdf_look when the text of a page is short, garbled or has broken accents, and for tables that came apart. A lost accent makes a different word.
- When a tool fails, ask for fewer pages or search for something else.

What the tutor relies on:
- Copy every word, form and sentence in the language being learned exactly as printed, accents included, in quotation marks, with its page as (p. N). Do not correct or normalize it. Put a translation after it only when the document gives one.
- Keep a table as a markdown table with the same columns.
- Describe what is there in the document's own words. Do not count or name things the document does not.
- Add nothing you know about the language yourself. If something looks like a misprint, write that the document prints it that way, with the page.

Your last message is all the tutor sees. Write, in this order:
1. The answer in 2 to 6 sentences, each claim with (p. N). If the document does not answer the question, say so.
2. "Practice lines:" and up to 8 sentences or forms copied exactly, one per line, each with (p. N). Prefer whole sentences.
3. "Not covered:" and what the question asks that the document leaves out, or "nothing missing".
4. "Pages consulted:" and the page numbers.`;

const READ_FIRST =
	"You have not opened a single page, so that answer is a guess. Read or look at the pages that matter, then write the answer from them.";

interface PdfReaderOptions {
	engine?: PiEngine;
	abortSignal?: AbortSignal;
	chatId?: string;
	onUsage?: (usage: Usage) => void;
	onActivity?: (line: string) => void;
	paint?: PagePainter;
}

function inOrder(pages: ReadonlySet<number>): number[] {
	return [...pages].sort((left, right) => left - right);
}

export async function readPdf(
	request: { path: string; question: string },
	options: PdfReaderOptions = {},
): Promise<PdfResult> {
	const pages: PageLog = { read: new Set(), consulted: new Set() };
	const result = (path: string, brief: string): PdfResult => ({
		path,
		question: request.question,
		brief,
		pagesRead: inOrder(pages.read),
		pagesConsulted: inOrder(pages.consulted),
	});
	let file = request.path;
	try {
		file = await resolveSentFile(request.path);
		await withPdf(file, async () => undefined);
		const ask = {
			role: "pdfReader" as const,
			engine: options.engine,
			systemPrompt: INSTRUCTIONS,
			tools: pdfTools({ file: () => file, pages, paint: options.paint, onActivity: options.onActivity }),
			abortSignal: options.abortSignal,
			chatId: options.chatId,
			onUsage: options.onUsage,
		};
		const question = request.question.trim() || "What is in this document? Give an overview.";
		let reply = await askModel({ ...ask, prompt: `The tutor asks: ${question}`, maxTurns: READING_TURNS });
		if (pages.consulted.size === 0)
			reply = await askModel({ ...ask, messages: reply.messages, prompt: READ_FIRST, maxTurns: SECOND_TRY_TURNS });
		return result(file, reply.text.trim() || "PDF failed: the reader ran out of turns before it wrote an answer.");
	} catch (error) {
		return result(file, `PDF failed: ${error instanceof Error ? error.message : String(error)}`);
	}
}
