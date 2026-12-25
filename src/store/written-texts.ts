import { PATHS } from "../../config.ts";
import type { WrittenText } from "../core/writing-analysis.ts";
import { appendJsonlCached, readJsonlCached } from "./file-cache.ts";

export function readWrittenTexts(): WrittenText[] {
	return [...readJsonlCached<WrittenText>(PATHS.writtenTexts).entries];
}

export function appendWrittenText(text: WrittenText): void {
	appendJsonlCached(PATHS.writtenTexts, text);
}
