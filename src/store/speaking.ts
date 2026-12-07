/**
 * Speaking reports (2026-11-17) — the active profile's
 * data/profiles/<language>/speaking/: one report per talk as
 * <id>.json, and index.jsonl with one line per talk, newest last. The
 * report is what /speak/live ends on and what the Speaking section of
 * Mistakes reads; the index is all the trend needs, so the list never
 * loads a whole talk.
 */

import fs from "node:fs";
import path from "node:path";
import { PATHS } from "../../config.ts";
import type { SpeakingIndexEntry, SpeakingReport } from "../core/speaking-trends.ts";
import { appendJsonlText, readJsonFile, readJsonlFile, writeFileAtomic } from "./atomic-file.ts";

const ID = /^[a-z0-9][a-z0-9-]*$/;

function dir(): string {
	return path.join(PATHS.data, "speaking");
}

function reportFile(id: string): string {
	if (!ID.test(id)) throw new Error(`bad speaking report id ${id}`);
	return path.join(dir(), `${id}.json`);
}

export const speakingStore = {
	put(report: SpeakingReport): void {
		writeFileAtomic(reportFile(report.id), JSON.stringify(report, null, 2));
	},
	get(id: string): SpeakingReport | null {
		if (!ID.test(id)) return null;
		return readJsonFile<SpeakingReport | null>(
			reportFile(id),
			(value) => value as SpeakingReport,
			() => null,
		);
	},
	list(): SpeakingReport[] {
		let files: string[];
		try {
			files = fs.readdirSync(dir()).filter((f) => f.endsWith(".json") && f !== "index.json");
		} catch {
			return [];
		}
		return files
			.map((f) => f.slice(0, -5))
			.filter((id) => ID.test(id))
			.map((id) => this.get(id))
			.filter((r): r is SpeakingReport => !!r)
			.sort((a, b) => a.at.localeCompare(b.at));
	},
	index(): SpeakingIndexEntry[] {
		return readJsonlFile<SpeakingIndexEntry>(path.join(dir(), "index.jsonl"));
	},
	addIndex(entry: SpeakingIndexEntry): void {
		const known = this.index().some((e) => e.id === entry.id);
		if (known) return;
		appendJsonlText(path.join(dir(), "index.jsonl"), `${JSON.stringify(entry)}\n`);
	},
	latest(): SpeakingReport | null {
		return this.list().at(-1) ?? null;
	},
	remove(id: string): boolean {
		try {
			fs.unlinkSync(reportFile(id));
			return true;
		} catch {
			return false;
		}
	},
};
