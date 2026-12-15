"use client";

import { createContext, useContext } from "react";

export const SessionMermaidContext = createContext<{
	openMermaid: (chart: string) => void;
	openFigure: (svg: string, inverted: boolean) => void;
} | null>(null);

export function useSessionMermaid() {
	return useContext(SessionMermaidContext);
}

export function chartSize(svg: string): { w: number; h: number } {
	const match = /<svg[^>]*\bviewBox="([\d.eE+-]+)\s+([\d.eE+-]+)\s+([\d.eE+-]+)\s+([\d.eE+-]+)"/.exec(svg);
	if (match) {
		const width = Number.parseFloat(match[3]!);
		const height = Number.parseFloat(match[4]!);
		if (Number.isFinite(width) && Number.isFinite(height) && width > 0 && height > 0) {
			return { w: width, h: height };
		}
	}
	const attr = (name: string): number | null => {
		const found = new RegExp(`<svg\\b[^>]*?\\b${name}\\s*=\\s*["'](\\d+(?:\\.\\d+)?)(?:px)?["']`, "i").exec(svg);
		if (!found) return null;
		const parsed = Number.parseFloat(found[1]!);
		return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
	};
	const width = attr("width");
	const height = attr("height");
	if (width !== null && height !== null) return { w: width, h: height };
	return { w: 600, h: 400 };
}
