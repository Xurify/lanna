import path from "node:path";
import { PATHS } from "../../config.ts";
import type { OutsideEntry } from "../core/outside.ts";
import { readJsonCached, writeJsonAtomicCached } from "./file-cache.ts";

interface OutsideFile {
	entries: OutsideEntry[];
}

const FILE = () => path.join(PATHS.data, "outside-listening.json");

function parseOutside(raw: string): OutsideFile {
	const parsed = JSON.parse(raw) as Partial<OutsideFile>;
	return { entries: Array.isArray(parsed.entries) ? parsed.entries : [] };
}

export const outsideStore = {
	readSnapshot(): { file: Readonly<OutsideFile>; generation: number } {
		const result = readJsonCached<OutsideFile>(FILE(), parseOutside, () => ({ entries: [] }));
		return { file: result.value, generation: result.generation };
	},
	read(): OutsideFile {
		return structuredClone(this.readSnapshot().file);
	},
	write(file: OutsideFile): void {
		writeJsonAtomicCached(FILE(), JSON.stringify(file, null, 2), structuredClone(file));
	},
};
