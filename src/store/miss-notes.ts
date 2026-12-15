import path from "node:path";
import { PATHS } from "../../config.ts";
import type { MissNote } from "../core/miss-note.ts";
import { readJsonFile, writeFileAtomic } from "./atomic-file.ts";

interface MissNotesFile {
	notes: Record<string, MissNote>;
}

const FILE = () => path.join(PATHS.data, "miss-notes.json");

export const missNoteStore = {
	read(): MissNotesFile {
		return readJsonFile(
			FILE(),
			(value) => {
				const raw = value as Partial<MissNotesFile>;
				return { notes: raw.notes && typeof raw.notes === "object" ? raw.notes : {} };
			},
			() => ({ notes: {} }),
		);
	},
	write(file: MissNotesFile): void {
		writeFileAtomic(FILE(), JSON.stringify(file, null, 2));
	},
	get(key: string): MissNote | undefined {
		return this.read().notes[key];
	},
	put(note: MissNote): void {
		const file = this.read();
		file.notes[note.key] = note;
		this.write(file);
	},
};
