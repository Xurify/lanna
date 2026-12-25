import { render } from "pele";
import { sanitizeSvgMarkup } from "../src/core/svg-sanitize.ts";

const LABEL_SIZE = 16;

export interface DrawnDiagram {
	svg: string;
	width: number;
	height: number;
}

export function drawDiagram(source: string): DrawnDiagram | null {
	try {
		const { svg } = render(source, { fontFamily: "ui-sans-serif, system-ui, sans-serif", fontSize: LABEL_SIZE });
		const [, width, height] = /viewBox="\S+\s+\S+\s+([\d.]+)\s+([\d.]+)"/.exec(svg) ?? [];
		if (!Number(width) || !Number(height)) return null;
		return { svg: sanitizeSvgMarkup(svg), width: Number(width), height: Number(height) };
	} catch {
		return null;
	}
}
