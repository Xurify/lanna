import fs from "node:fs";
import path from "node:path";
import { PATHS } from "../../config.ts";
import { appendJsonlText } from "./atomic-file.ts";
import { ensureReadmes } from "./corpus.ts";

export interface NearMiss {
	sk: string;
	en: string;
	near: string[];
	model: string;
	createdAt: string;
	tokens?: { input: number; output: number };
}

const FILE = () => path.join(PATHS.distractors, "near-misses.jsonl");

const key = (sk: string) => sk.normalize("NFC").trim();

let cache: { file: string; mtime: number; size: number; map: Map<string, NearMiss> } | null = null;

function read(): Map<string, NearMiss> {
	const file = FILE();
	let stat: fs.Stats;
	try {
		stat = fs.statSync(file);
	} catch {
		cache = null;
		return new Map();
	}
	if (cache && cache.file === file && cache.mtime === stat.mtimeMs && cache.size === stat.size) return cache.map;
	const map = new Map<string, NearMiss>();
	for (const line of fs.readFileSync(file, "utf-8").split("\n")) {
		if (!line.trim()) continue;
		try {
			const e = JSON.parse(line) as NearMiss;
			if (e && typeof e.sk === "string" && Array.isArray(e.near)) map.set(key(e.sk), e);
		} catch {}
	}
	cache = { file, mtime: stat.mtimeMs, size: stat.size, map };
	return map;
}

export const distractorStore = {
	get(sk: string): NearMiss | undefined {
		return read().get(key(sk));
	},
	append(entries: readonly NearMiss[]): void {
		if (entries.length === 0) return;
		appendJsonlText(FILE(), entries.map((e) => `${JSON.stringify({ ...e, sk: key(e.sk) })}\n`).join(""));
		cache = null;
		ensureReadmes();
	},
	reset(): void {
		cache = null;
	},
};
