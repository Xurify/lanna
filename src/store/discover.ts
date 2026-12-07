import fs from "node:fs";
import path from "node:path";
import { PATHS } from "../../config.ts";
import {
	rejudgeSpoken,
	type Creator,
	type FoundChannel,
	type FoundVideo,
	type ScannedVideo,
	type YouTubeAccount,
} from "../core/discover.ts";
import type { StoryUsage } from "../core/reading.ts";
import { invalidateFileCache, readJsonCached, writeJsonAtomicCached } from "./file-cache.ts";

const dir = () => path.join(PATHS.media, "discover");
const file = (name: string) => path.join(dir(), name);

function readJsonSnapshot<T>(name: string, parse: (raw: string) => T, fallback: () => T): T {
	return readJsonCached<T>(file(name), parse, fallback).value;
}

function writeJson<T>(name: string, value: T, cachedValue?: T): void {
	writeJsonAtomicCached(file(name), JSON.stringify(value, null, "\t"), cachedValue);
}

interface CreatorsFile {
	creators: Creator[];
	keepReady: boolean;
	refreshedAt?: string;
}

export interface YouTubeSignals {
	history?: { at: string; via: "account" | "takeout"; videos: FoundVideo[] };
	recommended?: { at: string; via: "account"; videos: FoundVideo[] };
	subscriptions?: { at: string; via: "account" | "takeout"; channels: FoundChannel[] };
	account?: { at: string } & YouTubeAccount;
}

export interface CaptionLines {
	title: string;
	channel?: string;
	durationSec: number;
	trackLang: string;
	kind: "captions" | "auto-captions" | "transcription";
	lines: Array<{ start: number; end: number; sk: string }>;
	at: string;
}

interface SearchesFile {
	key: string;
	at: string;
	queries: string[];
	model: string;
	usage?: StoryUsage;
}

const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;

function parseCreators(raw: string): CreatorsFile {
	const parsed = JSON.parse(raw) as Partial<CreatorsFile>;
	return {
		creators: Array.isArray(parsed.creators) ? parsed.creators : [],
		keepReady: parsed.keepReady !== false,
		...(parsed.refreshedAt ? { refreshedAt: parsed.refreshedAt } : {}),
	};
}

function parseScans(raw: string): Record<string, ScannedVideo> {
	const parsed = JSON.parse(raw) as Record<string, ScannedVideo> | null;
	if (!parsed || typeof parsed !== "object") return {};
	return Object.fromEntries(Object.entries(parsed).map(([id, value]) => [id, rejudgeSpoken(value)]));
}

export const discoverStore = {
	creators(): CreatorsFile {
		return structuredClone(
			readJsonSnapshot<CreatorsFile>("creators.json", parseCreators, () => ({ creators: [], keepReady: true })),
		);
	},
	putCreators(creatorsFile: CreatorsFile): void {
		const normalized: CreatorsFile = {
			creators: Array.isArray(creatorsFile.creators) ? structuredClone(creatorsFile.creators) : [],
			keepReady: creatorsFile.keepReady !== false,
			...(creatorsFile.refreshedAt ? { refreshedAt: creatorsFile.refreshedAt } : {}),
		};
		writeJson("creators.json", creatorsFile, normalized);
	},
	scansSnapshot(): Readonly<Record<string, ScannedVideo>> {
		return readJsonSnapshot<Record<string, ScannedVideo>>("scans.json", parseScans, () => ({}));
	},
	scans(): Record<string, ScannedVideo> {
		return structuredClone(this.scansSnapshot());
	},
	putScans(scans: Record<string, ScannedVideo>): void {
		const rejudged = Object.fromEntries(
			Object.entries(scans).map(([id, value]) => [id, rejudgeSpoken(structuredClone(value))]),
		);
		writeJson("scans.json", scans, rejudged);
	},
	putText(id: string, lang: string, lines: readonly string[]): void {
		if (!VIDEO_ID.test(id)) return;
		const target = path.join(dir(), "text", `${id}.${lang.replace(/[^a-zA-Z-]/g, "")}.txt`);
		fs.mkdirSync(path.dirname(target), { recursive: true });
		fs.writeFileSync(target, `${lines.join("\n")}\n`, "utf-8");
	},
	text(id: string, lang: string): string[] | null {
		if (!VIDEO_ID.test(id)) return null;
		try {
			return fs
				.readFileSync(path.join(dir(), "text", `${id}.${lang.replace(/[^a-zA-Z-]/g, "")}.txt`), "utf-8")
				.split("\n")
				.filter((line) => line.trim());
		} catch {
			return null;
		}
	},
	youtube(): YouTubeSignals {
		return structuredClone(
			readJsonSnapshot<YouTubeSignals>(
				"youtube.json",
				(raw) => JSON.parse(raw) as YouTubeSignals,
				() => ({}),
			),
		);
	},
	putYoutube(signals: YouTubeSignals): void {
		writeJson("youtube.json", signals, structuredClone(signals));
	},
	clearYoutube(): void {
		const target = file("youtube.json");
		fs.rmSync(target, { force: true });
		invalidateFileCache(target);
	},
	searches(): SearchesFile | null {
		const parsed = readJsonSnapshot<SearchesFile | null>(
			"searches.json",
			(raw) => {
				const value = JSON.parse(raw) as SearchesFile | null;
				return value && Array.isArray(value.queries) ? value : null;
			},
			() => null,
		);
		return parsed ? structuredClone(parsed) : null;
	},
	putSearches(searches: SearchesFile): void {
		writeJson("searches.json", searches, structuredClone(searches));
	},
	putLines(id: string, lines: CaptionLines): void {
		if (!VIDEO_ID.test(id)) return;
		writeJson(`lines/${id}.json`, lines, structuredClone(lines));
	},
	lines(id: string): CaptionLines | null {
		if (!VIDEO_ID.test(id)) return null;
		const parsed = readJsonSnapshot<CaptionLines | null>(
			`lines/${id}.json`,
			(raw) => {
				const value = JSON.parse(raw) as CaptionLines | null;
				return value && Array.isArray(value.lines) ? value : null;
			},
			() => null,
		);
		return parsed ? structuredClone(parsed) : null;
	},
	avatars(): Record<string, string> {
		return {
			...readJsonSnapshot<Record<string, string>>(
				"avatars.json",
				(raw) => {
					const parsed = JSON.parse(raw) as Record<string, unknown> | null;
					return Object.fromEntries(
						Object.entries(parsed && typeof parsed === "object" ? parsed : {}).filter(
							(entry): entry is [string, string] => typeof entry[1] === "string",
						),
					);
				},
				() => ({}),
			),
		};
	},
	putAvatars(avatars: Record<string, string>): void {
		writeJson("avatars.json", avatars, { ...avatars });
	},
	dismissedChannels(): Set<string> {
		const list = readJsonSnapshot<string[]>(
			"dismissed-channels.json",
			(raw) => {
				const parsed = JSON.parse(raw) as unknown;
				return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === "string") : [];
			},
			() => [],
		);
		return new Set(list);
	},
	dismissChannel(id: string): void {
		if (!/^UC[A-Za-z0-9_-]{22}$/.test(id)) return;
		const dismissed = this.dismissedChannels();
		dismissed.add(id);
		const list = [...dismissed];
		writeJson("dismissed-channels.json", list, list);
	},
	dismissed(): Set<string> {
		const list = readJsonSnapshot<string[]>(
			"dismissed.json",
			(raw) => {
				const parsed = JSON.parse(raw) as unknown;
				return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === "string") : [];
			},
			() => [],
		);
		return new Set(list);
	},
	dismiss(id: string): void {
		if (!VIDEO_ID.test(id)) return;
		const dismissed = this.dismissed();
		dismissed.add(id);
		const list = [...dismissed];
		writeJson("dismissed.json", list, list);
	},
};
