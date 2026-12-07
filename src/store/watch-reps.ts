/**
 * Watch lines to hear again in Listen (2026-11-05): the active
 * profile's data/profiles/<language>/watch-reps.json, one entry per line
 * (the scheduling is in src/core/watch-reps.ts). Written through a temp file
 * and a rename, as the milestones file is (src/store/milestones.ts).
 */

import path from "node:path";
import { PATHS } from "../../config.ts";
import type { WatchRep } from "../core/watch-reps.ts";
import { readJsonFile, writeFileAtomic } from "./atomic-file.ts";

interface WatchRepsFile {
	lines: WatchRep[];
}

const FILE = () => path.join(PATHS.data, "watch-reps.json");

export const watchRepStore = {
	read(): WatchRepsFile {
		return readJsonFile(
			FILE(),
			(value) => {
				const raw = value as Partial<WatchRepsFile>;
				return { lines: Array.isArray(raw.lines) ? raw.lines : [] };
			},
			() => ({ lines: [] }),
		);
	},
	write(file: WatchRepsFile): void {
		writeFileAtomic(FILE(), JSON.stringify(file, null, 2));
	},
	/** Adds the lines whose id is not on file, waiting or retired: a line is
	 *  queued once. Returns the ids added. */
	addNew(lines: readonly WatchRep[]): string[] {
		const file = this.read();
		const have = new Set(file.lines.map((l) => l.id));
		const added: string[] = [];
		for (const line of lines) {
			if (have.has(line.id)) continue;
			have.add(line.id);
			file.lines.push(line);
			added.push(line.id);
		}
		if (added.length) this.write(file);
		return added;
	},
	replace(lines: readonly WatchRep[]): void {
		const next = new Map(lines.map((l) => [l.id, l]));
		const file = this.read();
		file.lines = file.lines.map((l) => next.get(l.id) ?? l);
		this.write(file);
	},
	active(): WatchRep[] {
		return this.read().lines.filter((l) => !l.retiredAt);
	},
};
