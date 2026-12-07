import path from "node:path";
import { PATHS } from "../../config.ts";
import { appendJsonlText, readJsonFile, readJsonlFile, writeFileAtomic } from "./atomic-file.ts";
import { isCheatsheetId } from "../core/cheatsheets.ts";
import type { SheetPractice } from "../core/sheet-listen.ts";
import type { ListenVerdict } from "../core/listen.ts";

export interface SheetListenLogRep {
	key: string;
	text: string;
	meaning: string;
	given: string;
	verdict: ListenVerdict;
	peeked: boolean;
	replays?: number;
	ms?: number;
	heardMs?: number;
}

export interface SheetListenLogLine {
	at: string;
	day: string;
	sheet: string;
	title: string;
	section?: string;
	ms?: number;
	reps: SheetListenLogRep[];
}

const dir = () => path.join(PATHS.cheatsheets, "practice");
const fileFor = (sheetId: string) => path.join(dir(), `${sheetId}.json`);
const logFile = () => path.join(dir(), "log.jsonl");

export const sheetPracticeStore = {
	read(sheetId: string): SheetPractice {
		if (!isCheatsheetId(sheetId)) return {};
		return readJsonFile<SheetPractice>(
			fileFor(sheetId),
			(value) => value as SheetPractice,
			() => ({}),
		);
	},

	write(sheetId: string, practice: SheetPractice): void {
		if (!isCheatsheetId(sheetId)) return;
		writeFileAtomic(fileFor(sheetId), JSON.stringify(practice, null, "\t"));
	},

	appendLog(line: SheetListenLogLine): void {
		appendJsonlText(logFile(), `${JSON.stringify(line)}\n`);
	},

	readLog(): SheetListenLogLine[] {
		return readJsonlFile<SheetListenLogLine>(logFile());
	},
};
