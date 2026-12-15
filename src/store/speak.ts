import fs from "node:fs";
import path from "node:path";
import { PATHS } from "../../config.ts";
import type { FluencyLogEntry } from "../core/fluency.ts";
import { speakCounts, type SpeakIndexEntry, type SpeakSession } from "../core/speak.ts";
import { appendJsonlText, readJsonFile, readJsonlFile, writeFileAtomic } from "./atomic-file.ts";

const INDEX = () => path.join(PATHS.speak, "index.jsonl");
const FLUENCY_LOG = () => path.join(PATHS.fluency, "log.jsonl");

const ID = /^[a-z0-9][a-z0-9-]*$/;

function sessionFile(id: string): string {
	if (!ID.test(id)) throw new Error(`bad speak id ${id}`);
	return path.join(PATHS.speak, `${id}.json`);
}

const readJsonl = readJsonlFile;

function appendJsonl(file: string, value: unknown): void {
	appendJsonlText(file, `${JSON.stringify(value)}\n`);
}

function speakIndexEntry(s: SpeakSession): SpeakIndexEntry {
	const c = speakCounts(s.turns);
	return {
		id: s.id,
		scene: s.scene,
		sceneTitle: s.sceneTitle,
		level: s.level,
		startedAt: s.startedAt,
		...(s.endedAt ? { endedAt: s.endedAt } : {}),
		turns: c.learner,
		prompts: c.prompts,
		repaired: c.repaired,
		corrections: s.summary?.corrections.length ?? 0,
		model: s.usage.model,
		...(s.xp !== undefined ? { xp: s.xp } : {}),
	};
}

export const speakStore = {
	get(id: string): SpeakSession | null {
		if (!ID.test(id)) return null;
		return readJsonFile<SpeakSession | null>(
			sessionFile(id),
			(value) => value as SpeakSession,
			() => null,
		);
	},
	put(s: SpeakSession): void {
		writeFileAtomic(sessionFile(s.id), JSON.stringify(s, null, "\t"));
	},
	index(s: SpeakSession): void {
		appendJsonl(INDEX(), speakIndexEntry(s));
	},
	list(): SpeakIndexEntry[] {
		return readJsonl<SpeakIndexEntry>(INDEX()).sort((a, b) => a.startedAt.localeCompare(b.startedAt));
	},
	putRecording(id: string, n: number, data: Uint8Array): string {
		if (!ID.test(id)) throw new Error(`bad speak id ${id}`);
		const name = `${String(n).padStart(2, "0")}.wav`;
		writeFileAtomic(path.join(PATHS.speak, id, name), data);
		return name;
	},
	unfinished(): SpeakSession[] {
		let files: string[];
		try {
			files = fs.readdirSync(PATHS.speak).filter((f) => f.endsWith(".json"));
		} catch {
			return [];
		}
		const ended = new Set(this.list().map((e) => e.id));
		return files
			.map((f) => f.slice(0, -5))
			.filter((id) => ID.test(id) && !ended.has(id))
			.map((id) => this.get(id))
			.filter((s): s is SpeakSession => !!s && !s.endedAt)
			.sort((a, b) => b.startedAt.localeCompare(a.startedAt));
	},
};

export const fluencyStore = {
	append(entry: FluencyLogEntry): void {
		appendJsonl(FLUENCY_LOG(), entry);
	},
	list(): FluencyLogEntry[] {
		return readJsonl<FluencyLogEntry>(FLUENCY_LOG());
	},
};
