import fs from "node:fs";
import path from "node:path";
import { PATHS } from "../../config.ts";
import { processWide } from "../core/process-wide.ts";
import type { ReadLogEntry, StoryIndexEntry, StoryRecord } from "../core/reading.ts";
import { appendJsonlCached, readJsonlCached } from "./file-cache.ts";

const INDEX = () => path.join(PATHS.stories, "index.jsonl");
const READS = () => path.join(PATHS.stories, "reads.jsonl");

function storyFile(id: string): string {
	if (!/^[a-z0-9][a-z0-9-]*$/.test(id)) throw new Error(`bad story id ${id}`);
	return path.join(PATHS.stories, `${id}.json`);
}

const parsedStories = processWide(
	"stories.parsed",
	() => new Map<string, { mtimeNs: bigint; size: bigint; story: StoryRecord }>(),
);

const listCache = processWide(
	"stories.list",
	() => new Map<string, { generation: number; entries: StoryIndexEntry[] }>(),
);

function deepFreeze<T>(value: T): T {
	if (value && typeof value === "object" && !Object.isFrozen(value)) {
		Object.freeze(value);
		for (const inner of Object.values(value)) deepFreeze(inner);
	}
	return value;
}

function indexEntryOf(story: StoryRecord): StoryIndexEntry {
	return {
		id: story.id,
		series: story.series,
		episode: story.episode,
		title: story.title,
		level: story.level,
		theme: story.theme,
		...(story.chapter ? { chapter: story.chapter } : {}),
		...(story.genre ? { genre: story.genre } : {}),
		...(story.topic ? { topic: story.topic } : {}),
		...(story.cover ? { cover: story.cover } : {}),
		createdAt: story.createdAt,
		wordCount: story.wordCount,
		coverage: story.coverage,
		newWords: story.newWords.map((word) => word.lemma),
		model: story.usage.model,
		...(story.source ? { source: story.source } : {}),
	};
}

function writeStoryFile(story: StoryRecord): void {
	const file = storyFile(story.id);
	fs.mkdirSync(path.dirname(file), { recursive: true });
	const tempPath = `${file}.${process.pid}.tmp`;
	fs.writeFileSync(tempPath, JSON.stringify(story, null, "\t"), "utf-8");
	fs.renameSync(tempPath, file);
	parsedStories.delete(file);
}

export const storyStore = {
	listSnapshot(): { entries: readonly StoryIndexEntry[]; generation: number } {
		const indexFile = INDEX();
		const result = readJsonlCached<StoryIndexEntry>(indexFile);
		const cached = listCache.get(indexFile);
		if (cached && cached.generation === result.generation) {
			return { entries: cached.entries, generation: result.generation };
		}
		const latest = new Map<string, StoryIndexEntry>();
		for (const entry of result.entries) latest.set(entry.id, entry);
		const sorted = [...latest.values()].sort(
			(left, right) => left.episode - right.episode || left.createdAt.localeCompare(right.createdAt),
		);
		listCache.set(indexFile, { generation: result.generation, entries: sorted });
		return { entries: sorted, generation: result.generation };
	},
	list(): StoryIndexEntry[] {
		return [...this.listSnapshot().entries];
	},
	get(id: string): StoryRecord | null {
		try {
			const file = storyFile(id);
			const { mtimeNs, size } = fs.statSync(file, { bigint: true });
			const kept = parsedStories.get(file);
			if (kept && kept.mtimeNs === mtimeNs && kept.size === size) return kept.story;
			const story = deepFreeze(JSON.parse(fs.readFileSync(file, "utf-8")) as StoryRecord);
			parsedStories.set(file, { mtimeNs, size, story });
			return story;
		} catch {
			return null;
		}
	},
	put(story: StoryRecord): void {
		writeStoryFile(story);
		const indexFile = INDEX();
		appendJsonlCached(indexFile, indexEntryOf(story));
		listCache.delete(indexFile);
	},
	replace(story: StoryRecord): void {
		writeStoryFile(story);
	},
	appendRead(entry: ReadLogEntry): void {
		appendJsonlCached(READS(), entry);
	},
	readsSnapshot(): { entries: readonly ReadLogEntry[]; generation: number } {
		const result = readJsonlCached<ReadLogEntry>(READS());
		return { entries: result.entries, generation: result.generation };
	},
	reads(): ReadLogEntry[] {
		return [...this.readsSnapshot().entries];
	},
};
