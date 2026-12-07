// Streamdown's built-in mermaid fullscreen portal is fixed to the whole window and has no styling hook.

import { render } from "pele";

import { sanitizeSvgMarkup } from "@/src/core";

export const MERMAID_FONT_SIZE = 16;

// Pele renders Mermaid syntax synchronously with zero dependencies (https://pele.run).
export async function renderMermaid(chart: string): Promise<string> {
	const { svg } = render(chart, {
		fontFamily: "ui-sans-serif, system-ui, sans-serif",
		fontSize: MERMAID_FONT_SIZE,
	});
	return sanitizeSvgMarkup(svg);
}
