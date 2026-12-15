import { CHEATSHEET_TITLE_MAX, CheatsheetParseError, parseSheetText, type CheatSection } from "./cheatsheets.ts";

export const DRAFT_PROMPT_MAX = 600;
export const DRAFT_PHRASES_DEFAULT = 40;

export interface CheatsheetDraft {
	title: string;
	sections: CheatSection[];
	text: string;
}

export interface DraftRequest {
	language: string;
	nonLatinScript: boolean;
	level: string;
	prompt: string;
	previous?: string;
	change?: string;
}

export function draftSystemPrompt(request: Pick<DraftRequest, "language" | "nonLatinScript" | "level">): string {
	return [
		`You write a phrase cheatsheet for an adult learning ${request.language} at CEFR ${request.level}.`,
		"Write the phrases a native speaker would really say, in natural spoken register, correct spelling and every diacritic.",
		"Keep each phrase short enough to say in one breath. No word lists without context unless the learner asks for one.",
		"",
		"Answer with the sheet only, in this plain-text format, and nothing else:",
		"Title: <a short English title>",
		"",
		"<Section title in English>",
		`<${request.language} phrase> | <say it> | <English meaning> | <optional short note>`,
		"",
		request.nonLatinScript
			? "Fill <say it> with a simple respelling in English letters, stress in capitals."
			: "Leave <say it> empty, so the line reads: phrase | | meaning.",
		"Group the phrases into 3 to 6 sections. Never use the | character inside a field. No Markdown, no numbering, no code fences.",
	].join("\n");
}

export function draftUserPrompt(request: Pick<DraftRequest, "prompt" | "previous" | "change">): string {
	const lines = [
		`The learner asked for: ${request.prompt}`,
		`Unless they asked for a number, write about ${DRAFT_PHRASES_DEFAULT} phrases.`,
	];
	if (request.previous) {
		lines.push("", "Your previous sheet was:", request.previous);
		lines.push(
			"",
			request.change
				? `Write it again with this change: ${request.change}`
				: "Write a different sheet for the same request: other phrases where you can.",
		);
	}
	return lines.join("\n");
}

export function parseDraft(answer: string, fallbackTitle: string): CheatsheetDraft {
	const lines = answer
		.replace(/\r\n?/g, "\n")
		.split("\n")
		.filter((line) => !/^\s*```/.test(line));
	let title = "";
	const titleAt = lines.findIndex((line) => /^\s*#*\s*title\s*:/i.test(line));
	if (titleAt >= 0) {
		title = lines[titleAt]!.replace(/^\s*#*\s*title\s*:\s*/i, "")
			.replace(/\*\*/g, "")
			.trim();
		lines.splice(titleAt, 1);
	}
	const text = lines.join("\n").trim();
	let sections: CheatSection[];
	try {
		sections = parseSheetText(text);
	} catch (err) {
		if (err instanceof CheatsheetParseError && err.message.startsWith("No phrases"))
			throw new CheatsheetParseError("The model did not write any phrases. Try again.");
		throw err;
	}
	return {
		title: (title || fallbackTitle).slice(0, CHEATSHEET_TITLE_MAX),
		sections,
		text,
	};
}

export function draftFallbackTitle(prompt: string): string {
	const clean = prompt.replace(/\s+/g, " ").trim();
	const short = clean.length > 60 ? `${clean.slice(0, 57).trimEnd()}…` : clean;
	return short.charAt(0).toUpperCase() + short.slice(1);
}
