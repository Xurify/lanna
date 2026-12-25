import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import type { Usage } from "@earendil-works/pi-ai";
import type { SearchProvider } from "../../core/search.ts";
import { askModel } from "../ask-model.ts";
import type { PiEngine } from "../models.ts";
import { webTools } from "./tools.ts";

const RESEARCH_TURNS = 12;

const INSTRUCTIONS = `You look things up on the web for a language tutor. You get one question and know nothing else about the lesson. The tutor teaches from what you write, so a wrong form or a made-up source reaches the learner.

How to work:
- Search from two to four angles: the plain question, the best authority (for a language question, a national dictionary, a language institute or an academic grammar), and recent news only when the answer changes with time.
- Open the two or three best pages with web_read. A search extract alone is not a source.
- For a PDF, use web_open_pdf, then pdf_find or pdf_text, and cite it with the page as (p. N).
- Search again when a part of the question is still open. Try another address when one fails.
- Prefer primary and official sources to blogs and forums, and current ones to old ones.
- When you cannot find something, write that you could not. Never invent a fact, a quotation or a source.

Your last message is all the tutor sees. Use this shape:

## Summary
The answer in two or three sentences.

## Findings
Numbered, each with its source as [title](address). Quote words and forms exactly as the source prints them.

## Gaps
What stays unanswered, or "none".`;

interface ResearchOptions {
	engine?: PiEngine;
	search?: () => SearchProvider | null;
	abortSignal?: AbortSignal;
	chatId?: string;
	onUsage?: (usage: Usage) => void;
	onToolStart?: (toolName: string, input: unknown) => void;
}

export async function researchWeb(question: string, options: ResearchOptions = {}): Promise<string> {
	const { search, ...request } = options;
	const downloads = await fs.mkdtemp(path.join(os.tmpdir(), "lanna-research-"));
	try {
		const { text } = await askModel({
			...request,
			role: "researcher",
			systemPrompt: INSTRUCTIONS,
			prompt: question,
			tools: webTools({ search, downloads }),
			maxTurns: RESEARCH_TURNS,
		});
		return text.trim();
	} finally {
		await fs.rm(downloads, { recursive: true, force: true });
	}
}
