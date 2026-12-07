import fs from "node:fs";
import path from "node:path";
import { PATHS } from "../../config.ts";
import type { Cefr } from "../core/curriculum.ts";
import { processWide } from "../core/process-wide.ts";
import type { ReadingDifficulty } from "../core/reading.ts";
import { readJsonCached, statFile, writeJsonAtomicCached } from "./file-cache.ts";

export interface ReadingSource {
	id: string;
	title: string;
	url?: string;
	site?: string;
	text: string;
	wordCount: number;
	sections: string[];
	level: Cefr;
	difficulty?: ReadingDifficulty;
	addedAt: string;
	truncated?: boolean;
	removedAt?: string;
}

interface SourceListCache {
	dirMtimeNs: bigint;
	generations: Map<string, number>;
	sources: ReadingSource[];
}

const listCache = processWide("store.readingSources.list", () => new Map<string, SourceListCache>());

function sourcesDir(): string {
	return path.join(PATHS.stories, "sources");
}

function sourceFile(id: string): string {
	if (!/^[a-z0-9][a-z0-9-]*$/.test(id)) throw new Error(`bad source id ${id}`);
	return path.join(sourcesDir(), `${id}.json`);
}

export const readingSourceStore = {
	list(): ReadingSource[] {
		const dir = sourcesDir();
		const dirStat = statFile(dir);
		if (!dirStat) {
			listCache.delete(dir);
			return [];
		}
		let filenames: string[];
		try {
			filenames = fs.readdirSync(dir).filter((name) => name.endsWith(".json"));
		} catch {
			listCache.delete(dir);
			return [];
		}
		const cached = listCache.get(dir);
		let unchanged =
			cached !== undefined && cached.dirMtimeNs === dirStat.mtimeNs && cached.generations.size === filenames.length;
		const items: Array<{ name: string; source: ReadingSource; generation: number }> = [];
		for (const name of filenames) {
			const result = readJsonCached<ReadingSource | null>(
				path.join(dir, name),
				(raw) => JSON.parse(raw) as ReadingSource,
				() => null,
			);
			if (!result.value) continue;
			if (unchanged && cached!.generations.get(name) !== result.generation) unchanged = false;
			items.push({ name, source: result.value, generation: result.generation });
		}
		if (unchanged && cached) return structuredClone(cached.sources);
		const sources = items.map((item) => item.source).sort((left, right) => left.addedAt.localeCompare(right.addedAt));
		const generations = new Map(items.map((item) => [item.name, item.generation]));
		listCache.set(dir, { dirMtimeNs: dirStat.mtimeNs, generations, sources });
		return structuredClone(sources);
	},

	get(id: string): ReadingSource | null {
		try {
			const cached = readJsonCached<ReadingSource | null>(
				sourceFile(id),
				(raw) => JSON.parse(raw) as ReadingSource,
				() => null,
			).value;
			return cached ? structuredClone(cached) : null;
		} catch {
			return null;
		}
	},

	put(source: ReadingSource): void {
		const file = sourceFile(source.id);
		writeJsonAtomicCached(file, JSON.stringify(source, null, "\t"), structuredClone(source));
		listCache.delete(sourcesDir());
	},

	findByUrl(url: string, difficulty: ReadingDifficulty): ReadingSource | null {
		return this.list().find((source) => source.url === url && (source.difficulty ?? "level") === difficulty) ?? null;
	},

	setRemoved(id: string, removedAt: string | null): void {
		const source = this.get(id);
		if (!source) return;
		if (removedAt) {
			source.removedAt = removedAt;
		} else {
			delete source.removedAt;
		}
		this.put(source);
	},
};
