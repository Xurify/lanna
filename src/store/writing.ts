import { PATHS } from "../../config.ts";
import type { WritingEntry } from "../core/writing.ts";
import { appendJsonlText, readJsonlFile } from "./atomic-file.ts";

export function readWriting(file = PATHS.writing): WritingEntry[] {
	return readJsonlFile<WritingEntry>(file);
}

export function appendWriting(entry: WritingEntry, file = PATHS.writing): void {
	appendJsonlText(file, `${JSON.stringify(entry)}\n`);
}
