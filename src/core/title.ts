import { splitAttachedPdfs } from "./attached-pdf.ts";

export const TITLE_MAX_CHARS = 72;

export function titleFromPrompt(prompt: string): string {
	const { pdfs, images, rest } = splitAttachedPdfs(prompt);
	const attached = pdfs[0] ? `PDF: ${pdfs[0].name}` : images[0] ? `Image: ${images[0].name}` : prompt;
	const title = (rest || attached).replace(/\s+/g, " ").trim();
	if (title.length <= TITLE_MAX_CHARS) return title;
	const lastSpace = title.lastIndexOf(" ", TITLE_MAX_CHARS);
	return `${title.slice(0, lastSpace > 0 ? lastSpace : TITLE_MAX_CHARS)}…`;
}
