import fs from "node:fs";
import path from "node:path";
import { PATHS } from "../../config.ts";
import { processWide } from "../core/process-wide.ts";
import { isVideoId, type VideoIndexEntry, type VideoRecord, type WatchLogEntry } from "../core/watch.ts";
import type { PrepRecord } from "../core/watch-prep.ts";
import type { SectionsRecord } from "../core/watch-sections.ts";
import type { SentenceCheckEntry } from "../core/watch-sentences.ts";
import {
	appendJsonlCached,
	invalidateFileCache,
	readJsonCached,
	readJsonlCached,
	writeJsonAtomicCached,
} from "./file-cache.ts";

const INDEX = () => path.join(PATHS.media, "index.jsonl");
const WATCHES = () => path.join(PATHS.media, "watches.jsonl");
const SENTENCES = () => path.join(PATHS.media, "sentences.jsonl");
const CHOSEN = () => path.join(PATHS.media, "chosen.json");
const SECTIONS = (id: string) => path.join(PATHS.media, "sections", `${id}.json`);
const PREP = (id: string) => path.join(PATHS.media, "prep", `${id}.json`);

const listCache = processWide(
	"videos.list",
	() => new Map<string, { generation: number; entries: VideoIndexEntry[] }>(),
);

function videoFile(id: string): string {
	if (!isVideoId(id)) throw new Error(`bad video id ${id}`);
	return path.join(PATHS.media, `${id}.json`);
}

function writeJson<T>(filePath: string, value: T): void {
	writeJsonAtomicCached(filePath, JSON.stringify(value, null, 2), structuredClone(value));
}

function readJson<T>(filePath: string): T | null {
	const result = readJsonCached<T | null>(
		filePath,
		(raw) => JSON.parse(raw) as T,
		() => null,
	);
	return result.value ? structuredClone(result.value) : null;
}

function idsIn(dir: string): string[] {
	try {
		return fs
			.readdirSync(dir)
			.filter((name) => name.endsWith(".json"))
			.map((name) => name.slice(0, -5))
			.filter(isVideoId);
	} catch {
		return [];
	}
}

function videoIndexEntryOf(video: VideoRecord): VideoIndexEntry {
	return {
		id: video.id,
		title: video.title,
		...(video.channel ? { channel: video.channel } : {}),
		...(video.channelId ? { channelId: video.channelId } : {}),
		durationSec: video.durationSec,
		level: video.level,
		createdAt: video.createdAt,
		coverage: video.coverage,
		...(video.measure ? { measure: video.measure } : {}),
		wordCount: video.wordCount,
		segments: video.segments.length,
		preTeach: video.preTeach.map((word) => word.lemma),
		source: video.source.kind,
		model: video.usage.model,
		lang: video.lang,
		trackLang: video.source.trackLang,
		...(video.coverageEstimated ? { estimated: true } : {}),
		...(video.fragment ? { fragment: video.fragment } : {}),
	};
}

export const videoStore = {
	listSnapshot(): { entries: readonly VideoIndexEntry[]; generation: number } {
		const indexFile = INDEX();
		const result = readJsonlCached<VideoIndexEntry>(indexFile);
		const cached = listCache.get(indexFile);
		if (cached && cached.generation === result.generation) {
			return { entries: cached.entries, generation: result.generation };
		}
		const seen = new Map<string, VideoIndexEntry>();
		for (const entry of result.entries) seen.set(entry.id, entry);
		let filled = false;
		for (const [id, entry] of seen) {
			if (entry.trackLang) continue;
			const full = this.get(id);
			if (!full) continue;
			seen.set(id, { ...entry, lang: full.lang, trackLang: full.source.trackLang });
			filled = true;
		}
		if (filled) {
			try {
				const tempPath = `${indexFile}.${process.pid}.tmp`;
				fs.writeFileSync(tempPath, `${[...seen.values()].map((entry) => JSON.stringify(entry)).join("\n")}\n`, "utf-8");
				fs.renameSync(tempPath, indexFile);
				invalidateFileCache(indexFile);
			} catch {
				// Read-only data folder: return the resolved list for this call.
			}
		}
		const sorted = [...seen.values()].sort((left, right) => left.createdAt.localeCompare(right.createdAt));
		const finalGeneration = filled ? readJsonlCached<VideoIndexEntry>(indexFile).generation : result.generation;
		listCache.set(indexFile, { generation: finalGeneration, entries: sorted });
		return { entries: sorted, generation: finalGeneration };
	},
	list(): VideoIndexEntry[] {
		return [...this.listSnapshot().entries];
	},
	get(id: string): VideoRecord | null {
		try {
			return readJson<VideoRecord>(videoFile(id));
		} catch {
			return null;
		}
	},
	put(video: VideoRecord): void {
		const file = videoFile(video.id);
		writeJsonAtomicCached(file, JSON.stringify(video, null, "\t"), structuredClone(video));
		const indexFile = INDEX();
		appendJsonlCached(indexFile, videoIndexEntryOf(video));
		listCache.delete(indexFile);
	},
	remove(id: string): boolean {
		const file = videoFile(id);
		const existed = fs.existsSync(file);
		fs.rmSync(file, { force: true });
		invalidateFileCache(file);
		const indexFile = INDEX();
		try {
			const kept = fs
				.readFileSync(indexFile, "utf-8")
				.split("\n")
				.filter((line) => {
					if (!line.trim()) return false;
					try {
						return (JSON.parse(line) as VideoIndexEntry).id !== id;
					} catch {
						return true;
					}
				});
			const tempPath = `${indexFile}.${process.pid}.tmp`;
			fs.writeFileSync(tempPath, kept.length ? `${kept.join("\n")}\n` : "", "utf-8");
			fs.renameSync(tempPath, indexFile);
			invalidateFileCache(indexFile);
			listCache.delete(indexFile);
		} catch {
			// No index yet.
		}
		const dir = path.join(PATHS.media, "captions");
		try {
			for (const name of fs.readdirSync(dir)) {
				if (name.startsWith(`${id}.`)) fs.rmSync(path.join(dir, name), { force: true });
			}
		} catch {
			// No captions folder.
		}
		return existed;
	},
	putCaptions(id: string, lang: string, ext: "json" | "xml" | "vtt", text: string): string {
		if (!isVideoId(id)) throw new Error(`bad video id ${id}`);
		const file = path.join(PATHS.media, "captions", `${id}.${lang.replace(/[^a-zA-Z-]/g, "")}.${ext}`);
		fs.mkdirSync(path.dirname(file), { recursive: true });
		fs.writeFileSync(file, text, "utf-8");
		return file;
	},
	captions(id: string, lang: string): { ext: "json" | "xml" | "vtt"; text: string } | null {
		if (!isVideoId(id)) return null;
		for (const ext of ["json", "xml", "vtt"] as const) {
			const file = path.join(PATHS.media, "captions", `${id}.${lang}.${ext}`);
			try {
				return { ext, text: fs.readFileSync(file, "utf-8") };
			} catch {
				// Try next extension.
			}
		}
		return null;
	},
	appendWatch(entry: WatchLogEntry): void {
		appendJsonlCached(WATCHES(), entry);
	},
	sections(id: string): SectionsRecord | null {
		if (!isVideoId(id)) return null;
		return readJson<SectionsRecord>(SECTIONS(id));
	},
	putSections(record: SectionsRecord): void {
		if (!isVideoId(record.videoId)) throw new Error(`not a video id: ${record.videoId}`);
		writeJson(SECTIONS(record.videoId), record);
	},
	allSections(): SectionsRecord[] {
		return idsIn(path.join(PATHS.media, "sections")).flatMap((id) => this.sections(id) ?? []);
	},
	prep(id: string): PrepRecord | null {
		if (!isVideoId(id)) return null;
		return readJson<PrepRecord>(PREP(id));
	},
	putPrep(record: PrepRecord): void {
		if (!isVideoId(record.videoId)) throw new Error(`not a video id: ${record.videoId}`);
		writeJson(PREP(record.videoId), record);
	},
	allPreps(): PrepRecord[] {
		return idsIn(path.join(PATHS.media, "prep")).flatMap((id) => this.prep(id) ?? []);
	},
	appendSentence(entry: SentenceCheckEntry): void {
		appendJsonlCached(SENTENCES(), entry);
	},
	sentencesSnapshot(): { entries: readonly SentenceCheckEntry[]; generation: number } {
		const result = readJsonlCached<SentenceCheckEntry>(SENTENCES());
		return { entries: result.entries, generation: result.generation };
	},
	sentences(): SentenceCheckEntry[] {
		return [...this.sentencesSnapshot().entries];
	},
	watchesSnapshot(): { entries: readonly WatchLogEntry[]; generation: number } {
		const result = readJsonlCached<WatchLogEntry>(WATCHES());
		return { entries: result.entries, generation: result.generation };
	},
	watches(): WatchLogEntry[] {
		return [...this.watchesSnapshot().entries];
	},
	chosenFor(day: string): string | null {
		const record = readJsonCached<{ day?: unknown; videoId?: unknown } | null>(
			CHOSEN(),
			(raw) => JSON.parse(raw) as { day?: unknown; videoId?: unknown },
			() => null,
		).value;
		return record?.day === day && typeof record.videoId === "string" && isVideoId(record.videoId)
			? record.videoId
			: null;
	},
	choose(day: string, videoId: string): void {
		if (!isVideoId(videoId)) throw new Error(`bad video id ${videoId}`);
		writeJson(CHOSEN(), { day, videoId });
	},
};
