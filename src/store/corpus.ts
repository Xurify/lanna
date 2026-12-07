import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { PATHS } from "../../config.ts";
import type { FirstAnswer } from "../core/first-try.ts";
import type { FormSlip } from "../core/form-slip.ts";
import { processWide } from "../core/process-wide.ts";
import { DATA_READMES } from "./corpus-readme.ts";
import {
	appendJsonlCached,
	invalidateFileCache,
	readJsonCached,
	readJsonlCached,
	statFile,
	writeJsonAtomicCached,
} from "./file-cache.ts";

export type AudioVoice = string;

export interface AudioClipEntry {
	key: string;
	lang: string;
	voice: AudioVoice;
	tier: string;
	model?: string;
	text: string | null;
	file: string;
	bytes: number;
	createdAt: string;
}

const AUDIO_INDEX = () => path.join(PATHS.audio, "index.jsonl");

export function audioKey(lang: string, voice: AudioVoice, text: string): string {
	const trimmed = text.normalize("NFC").trim();
	return crypto.createHash("sha256").update(`${lang}\u0000${voice}\u0000${trimmed}`).digest("hex");
}

export function slugify(text: string, max = 48): string {
	const ascii = text
		.normalize("NFD")
		.replace(/[\u0300-\u036f]/g, "")
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-+|-+$/g, "");
	const cut = ascii.slice(0, max);
	return cut.replace(/-+$/g, "") || "clip";
}

function clipRelativePath(entry: Pick<AudioClipEntry, "lang" | "voice" | "key" | "text">, ext: string): string {
	const name = entry.text ? slugify(entry.text) : "unknown";
	return `${entry.lang}/${entry.voice}/${name}-${entry.key.slice(0, 12)}.${ext}`;
}

interface AudioMapCache {
	file: string;
	generation: number;
	processedCount: number;
	map: Map<string, AudioClipEntry>;
}

interface LessonLogCache {
	dir: string;
	dirMtimeNs: bigint;
	dayGenerations: Map<string, number>;
	entries: LessonLogEntry[];
	generation: number;
}

const corpusCache = processWide("store.corpus.cache", () => ({
	audioMap: new Map<string, AudioMapCache>(),
	lessonLog: new Map<string, LessonLogCache>(),
	readmesWritten: new Set<string>(),
	lessonLogGeneration: 1,
}));

export function readAudioIndex(): Map<string, AudioClipEntry> {
	const file = AUDIO_INDEX();
	const result = readJsonlCached<AudioClipEntry>(file);
	const cached = corpusCache.audioMap.get(file);
	if (cached && cached.generation === result.generation) return cached.map;

	let map: Map<string, AudioClipEntry>;
	let startIndex = 0;
	if (cached && result.entries.length >= cached.processedCount && cached.processedCount > 0) {
		map = cached.map;
		startIndex = cached.processedCount;
	} else {
		map = new Map<string, AudioClipEntry>();
	}
	for (let index = startIndex; index < result.entries.length; index++) {
		const entry = result.entries[index];
		if (entry && typeof entry.key === "string") map.set(entry.key, entry);
	}
	corpusCache.audioMap.set(file, {
		file,
		generation: result.generation,
		processedCount: result.entries.length,
		map,
	});
	return map;
}

export function listAudioClips(): AudioClipEntry[] {
	return [...readAudioIndex().values()];
}

export function findAudioClip(key: string): (AudioClipEntry & { absolute: string }) | null {
	const entry = readAudioIndex().get(key);
	if (!entry) return null;
	const absolute = path.join(PATHS.audio, entry.file);
	try {
		if (fs.statSync(absolute).size > 0) return { ...entry, absolute };
	} catch {
		return null;
	}
	return null;
}

export function setAsideAudioClip(entry: { file: string }, now: Date = new Date()): void {
	if (!entry.file) return;
	const old = path.join(PATHS.audio, entry.file);
	if (!fs.existsSync(old)) return;
	const moved = path.join(PATHS.audio, "replaced", now.toISOString().replace(/[:.]/g, "-"), entry.file);
	fs.mkdirSync(path.dirname(moved), { recursive: true });
	fs.renameSync(old, moved);
}

export function storeAudioClip(input: {
	key: string;
	lang: string;
	voice: AudioVoice;
	tier: string;
	model?: string;
	text: string;
	ext: "mp3" | "wav";
	data: Buffer;
	now?: Date;
}): AudioClipEntry & { absolute: string } {
	const entry: AudioClipEntry = {
		key: input.key,
		lang: input.lang,
		voice: input.voice,
		tier: input.tier,
		...(input.model ? { model: input.model } : {}),
		text: input.text.normalize("NFC").trim(),
		file: clipRelativePath({ lang: input.lang, voice: input.voice, key: input.key, text: input.text }, input.ext),
		bytes: input.data.length,
		createdAt: (input.now ?? new Date()).toISOString(),
	};
	const absolute = path.join(PATHS.audio, entry.file);
	fs.mkdirSync(path.dirname(absolute), { recursive: true });
	const tempPath = `${absolute}.${process.pid}.tmp`;
	fs.writeFileSync(tempPath, input.data);
	fs.renameSync(tempPath, absolute);
	const indexFile = AUDIO_INDEX();
	const generation = appendJsonlCached(indexFile, entry);
	const cached = corpusCache.audioMap.get(indexFile);
	if (cached) {
		cached.map.set(entry.key, entry);
		cached.processedCount += 1;
		cached.generation = generation;
	}
	ensureReadmes();
	return { ...entry, absolute };
}

export interface MigrationCandidate {
	lang: string;
	voice: AudioVoice;
	text: string;
}

export function migrateLegacyAudio(
	candidates: () => Iterable<MigrationCandidate>,
	fallbackLang = "sk",
): { moved: number; matched: number } {
	const legacy = PATHS.audioLegacy;
	let files: string[];
	try {
		files = fs.readdirSync(legacy).filter((name) => /^[0-9a-f]{64}\.(mp3|wav)$/.test(name));
	} catch {
		return { moved: 0, matched: 0 };
	}
	if (files.length === 0) {
		try {
			fs.rmdirSync(legacy);
			fs.rmdirSync(path.dirname(legacy));
		} catch {
			// Ignore non-empty or already removed directory.
		}
		return { moved: 0, matched: 0 };
	}
	const byKey = new Map<string, MigrationCandidate>();
	for (const candidate of candidates()) {
		const text = candidate.text.normalize("NFC").trim();
		if (!text) continue;
		byKey.set(audioKey(candidate.lang, candidate.voice, text), { ...candidate, text });
	}
	const index = readAudioIndex();
	let moved = 0;
	let matched = 0;
	const indexFile = AUDIO_INDEX();
	for (const filename of files) {
		const key = filename.slice(0, 64);
		const ext = filename.slice(65);
		const from = path.join(legacy, filename);
		let fileStats: fs.Stats;
		try {
			fileStats = fs.statSync(from);
		} catch {
			continue;
		}
		if (index.has(key)) {
			fs.rmSync(from, { force: true });
			continue;
		}
		const hit = byKey.get(key);
		const entry: AudioClipEntry = {
			key,
			lang: hit?.lang ?? fallbackLang,
			voice: hit?.voice ?? "female",
			tier: "unknown",
			text: hit?.text ?? null,
			file: clipRelativePath(
				{ lang: hit?.lang ?? fallbackLang, voice: hit?.voice ?? "female", key, text: hit?.text ?? null },
				ext,
			),
			bytes: fileStats.size,
			createdAt: fileStats.mtime.toISOString(),
		};
		const to = path.join(PATHS.audio, entry.file);
		fs.mkdirSync(path.dirname(to), { recursive: true });
		try {
			fs.renameSync(from, to);
		} catch {
			fs.copyFileSync(from, to);
			fs.rmSync(from, { force: true });
		}
		appendJsonlCached(indexFile, entry);
		moved += 1;
		if (hit) matched += 1;
	}
	invalidateFileCache(indexFile);
	corpusCache.audioMap.delete(indexFile);
	try {
		fs.rmdirSync(legacy);
		fs.rmdirSync(path.dirname(legacy));
	} catch {
		// Leave directory if other files remain.
	}
	ensureReadmes();
	return { moved, matched };
}

export interface LessonLogRep {
	itemId: string;
	kind: string;
	unit: string;
	slug: string;
	lemma: string;
	gloss: string;
	sentence: string;
	translation: string;
	answer: string;
	given: string;
	verdict: "exact" | "accents" | "wrong";
	assisted: boolean;
	hint?: string;
	trigger?: string;
	options?: string[];
	mixed?: boolean;
	again?: boolean;
	ms?: number;
	heardMs?: number;
	replays?: number;
	peeked?: boolean;
	words?: number;
	stretch?: string[];
	gender?: string;
	first?: FirstAnswer;
	slip?: FormSlip;
	drill?: string;
}

export interface LessonLogEntry {
	id: string;
	at: string;
	day: string;
	unit: string;
	mode: "lesson" | "blitz" | "mixups" | "personal" | "placement" | "listen" | "speak" | "fluency" | "ear-gym";
	ms?: number;
	xp: number;
	correct: number;
	total: number;
	perfect: boolean;
	queued: string[];
	reps: LessonLogRep[];
}

const lessonFile = (day: string) => path.join(PATHS.lessons, `${day}.jsonl`);

export function appendLessonLog(entry: LessonLogEntry): void {
	if (!/^\d{4}-\d{2}-\d{2}$/.test(entry.day)) throw new Error(`bad day ${entry.day}`);
	const file = lessonFile(entry.day);
	appendJsonlCached(file, entry);
	corpusCache.lessonLog.delete(PATHS.lessons);
	ensureReadmes();
}

export function readLessonLogSnapshot(): { entries: readonly LessonLogEntry[]; generation: number } {
	const dir = PATHS.lessons;
	const dirStat = statFile(dir);
	if (!dirStat) {
		corpusCache.lessonLog.delete(dir);
		return { entries: [], generation: 0 };
	}

	let days: string[];
	try {
		days = fs
			.readdirSync(dir)
			.filter((name) => /^\d{4}-\d{2}-\d{2}\.jsonl$/.test(name))
			.sort();
	} catch {
		corpusCache.lessonLog.delete(dir);
		return { entries: [], generation: 0 };
	}

	const cached = corpusCache.lessonLog.get(dir);
	let unchanged =
		cached !== undefined && cached.dirMtimeNs === dirStat.mtimeNs && cached.dayGenerations.size === days.length;

	const dayResults: Array<{ name: string; entries: readonly LessonLogEntry[]; generation: number }> = [];
	for (const name of days) {
		const result = readJsonlCached<LessonLogEntry>(path.join(dir, name));
		if (unchanged && cached!.dayGenerations.get(name) !== result.generation) {
			unchanged = false;
		}
		dayResults.push({ name, entries: result.entries, generation: result.generation });
	}

	if (unchanged && cached) {
		return { entries: cached.entries, generation: cached.generation };
	}

	const merged: LessonLogEntry[] = [];
	const dayGenerations = new Map<string, number>();
	for (const item of dayResults) {
		dayGenerations.set(item.name, item.generation);
		for (const entry of item.entries) merged.push(entry);
	}
	corpusCache.lessonLogGeneration += 1;
	const generation = corpusCache.lessonLogGeneration;
	corpusCache.lessonLog.set(dir, {
		dir,
		dirMtimeNs: dirStat.mtimeNs,
		dayGenerations,
		entries: merged,
		generation,
	});
	return { entries: merged, generation };
}

export function readLessonLog(): LessonLogEntry[] {
	return [...readLessonLogSnapshot().entries];
}

interface WhyEntry {
	key: string;
	lang: string;
	sentence: string;
	answer: string;
	lemma: string;
	given: string;
	translation?: string;
	focus?: string;
	chatId: string;
	createdAt: string;
	reused: number;
}

const WHY_FILE = () => path.join(PATHS.lessons, "why-index.json");

export function whyKey(lang: string, sentence: string, answer: string): string {
	return crypto
		.createHash("sha256")
		.update(`${lang}\u0000${sentence.normalize("NFC").trim()}\u0000${answer.normalize("NFC").trim()}`)
		.digest("hex")
		.slice(0, 24);
}

function parseWhyIndex(raw: string): Record<string, WhyEntry> {
	const parsed = JSON.parse(raw) as { entries?: Record<string, WhyEntry> };
	return parsed.entries ?? {};
}

function readWhyIndexSnapshot(): Readonly<Record<string, WhyEntry>> {
	return readJsonCached<Record<string, WhyEntry>>(WHY_FILE(), parseWhyIndex, () => ({})).value;
}

function readWhyIndex(): Record<string, WhyEntry> {
	return structuredClone(readWhyIndexSnapshot());
}

function writeWhyIndex(entries: Record<string, WhyEntry>): void {
	const serialized = JSON.stringify({ version: 1, entries }, null, "\t");
	writeJsonAtomicCached(WHY_FILE(), serialized, structuredClone(entries));
}

export function findWhy(key: string): WhyEntry | null {
	const entry = readWhyIndexSnapshot()[key];
	return entry ? { ...entry } : null;
}

export function listWhy(): WhyEntry[] {
	return Object.values(readWhyIndexSnapshot()).map((entry) => ({ ...entry }));
}

export function rememberWhy(entry: Omit<WhyEntry, "createdAt" | "reused"> & { createdAt?: string }): WhyEntry {
	const entries = readWhyIndex();
	const full: WhyEntry = { ...entry, createdAt: entry.createdAt ?? new Date().toISOString(), reused: 0 };
	entries[entry.key] = full;
	writeWhyIndex(entries);
	ensureReadmes();
	return full;
}

export function countWhyReuse(key: string): void {
	const entries = readWhyIndex();
	const existing = entries[key];
	if (!existing) return;
	existing.reused = (existing.reused ?? 0) + 1;
	writeWhyIndex(entries);
}

export function forgetWhy(key: string): void {
	const entries = readWhyIndex();
	if (!(key in entries)) return;
	delete entries[key];
	writeWhyIndex(entries);
}

export function ensureReadmes(force = false): void {
	const targets: Array<[string, string]> = [
		[path.join(PATHS.base, "README.md"), DATA_READMES.root],
		[path.join(PATHS.audio, "README.md"), DATA_READMES.audio],
		[path.join(PATHS.data, "README.md"), DATA_READMES.profile],
		[path.join(PATHS.lessons, "README.md"), DATA_READMES.lessons],
		[path.join(PATHS.chats, "README.md"), DATA_READMES.chats],
		[path.join(PATHS.stories, "README.md"), DATA_READMES.stories],
		[path.join(PATHS.speak, "README.md"), DATA_READMES.speak],
		[path.join(PATHS.fluency, "README.md"), DATA_READMES.fluency],
		[path.join(PATHS.media, "README.md"), DATA_READMES.media],
		[path.join(PATHS.distractors, "README.md"), DATA_READMES.distractors],
		[path.join(PATHS.cheatsheets, "README.md"), DATA_READMES.cheatsheets],
	];
	for (const [file, text] of targets) {
		if (corpusCache.readmesWritten.has(file) && !force) continue;
		try {
			if (!fs.existsSync(path.dirname(file))) continue;
			let current = "";
			try {
				current = fs.readFileSync(file, "utf-8");
			} catch {
				// Absent README will be written below.
			}
			if (current !== text) fs.writeFileSync(file, text, "utf-8");
			corpusCache.readmesWritten.add(file);
		} catch {
			// Best-effort helper documentation.
		}
	}
}
