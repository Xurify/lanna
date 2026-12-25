import { READING_SIZES } from "@/src/core";

const PROPERTY = "--lanna-prose-size";

export function readingSizeStyle(size: number = READING_SIZES.standard): Record<string, string> {
	return { [PROPERTY]: `${size}px` };
}

export function applyReadingSize(size: number | undefined): void {
	for (const [name, value] of Object.entries(readingSizeStyle(size)))
		document.documentElement.style.setProperty(name, value);
}
