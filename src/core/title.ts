import { splitAttachedPdfs } from "./attached-pdf.ts";

export const TITLE_MAX_CHARS = 72;

export function titleFromPrompt(prompt: string): string {
	const { pdfs, images, rest } = splitAttachedPdfs(prompt);
	const words = rest || (pdfs[0] ? `PDF: ${pdfs[0].name}` : images[0] ? `Image: ${images[0].name}` : prompt);
	const oneLine = words.replace(/\s+/g, " ").trim();
	if (oneLine.length <= TITLE_MAX_CHARS) return oneLine;
	let cut = -1;
	for (let i = TITLE_MAX_CHARS; i > 0; i--) {
		if (oneLine[i - 1] === " ") {
			cut = i - 1;
			break;
		}
	}
	if (cut < 0) cut = TITLE_MAX_CHARS;
	return `${oneLine.slice(0, cut)}…`;
}
