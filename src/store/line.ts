import path from "node:path";
import { PATHS } from "../../config.ts";
import type { LineRecord } from "../core/line.ts";
import { appendJsonlCached, readJsonlCached } from "./file-cache.ts";

const FILE = () => path.join(PATHS.line, "log.jsonl");

export const lineStore = {
	readSnapshot(): { entries: readonly LineRecord[]; generation: number } {
		const result = readJsonlCached<LineRecord>(FILE());
		return { entries: result.entries, generation: result.generation };
	},
	read(): LineRecord[] {
		return [...this.readSnapshot().entries];
	},
	append(record: LineRecord): void {
		appendJsonlCached(FILE(), record);
	},
};
