import fs from "node:fs";
import { processWide } from "../core/process-wide.ts";
import {
	appendJsonlText,
	isMissingFileError,
	preserveCorrupt,
	readTextIfPresent,
	retryWhileBusy,
	writeFileAtomic,
} from "./atomic-file.ts";

export interface FileStatSignature {
	ino: bigint;
	mtimeNs: bigint;
	ctimeNs: bigint;
	size: bigint;
}

interface JsonCacheEntry {
	stat: FileStatSignature;
	generation: number;
	value: unknown;
}

interface JsonlCacheEntry {
	stat: FileStatSignature;
	generation: number;
	prefix: Buffer;
	tail: Buffer;
	entries: unknown[];
}

const PROBE_BYTES = 64;
const NEWLINE = 0x0a;

const state = processWide("store.fileCache", () => ({
	nextGeneration: 1,
	epoch: 1,
	json: new Map<string, JsonCacheEntry>(),
	jsonl: new Map<string, JsonlCacheEntry>(),
}));

export function fileCacheEpoch(): number {
	return state.epoch;
}

export function bumpGeneration(): number {
	state.nextGeneration += 1;
	return state.nextGeneration;
}

export function statFile(filePath: string): FileStatSignature | null {
	try {
		const stats = fs.statSync(filePath, { bigint: true });
		return signatureOf(stats);
	} catch {
		return null;
	}
}

function signatureOf(stats: fs.BigIntStats): FileStatSignature {
	return { ino: stats.ino, mtimeNs: stats.mtimeNs, ctimeNs: stats.ctimeNs, size: stats.size };
}

// Timestamps tick in coarse steps (about 16 ms on NTFS, one jiffy on Linux), so two same-size writes in
// one tick share mtime, ctime and size. Every write here replaces the file by rename, which gives it a
// new inode, so the inode tells those versions apart.
export function sameStat(left: FileStatSignature, right: FileStatSignature): boolean {
	return (
		left.ino === right.ino &&
		left.mtimeNs === right.mtimeNs &&
		left.ctimeNs === right.ctimeNs &&
		left.size === right.size
	);
}

function readEdgeBytes(fileDescriptor: number, fileSize: number): { prefix: Buffer; tail: Buffer } {
	const prefixLength = Math.min(PROBE_BYTES, fileSize);
	const prefix = Buffer.allocUnsafe(prefixLength);
	if (prefixLength > 0) fs.readSync(fileDescriptor, prefix, 0, prefixLength, 0);

	const tailLength = Math.min(PROBE_BYTES, fileSize);
	const tailOffset = Math.max(0, fileSize - tailLength);
	const tail = Buffer.allocUnsafe(tailLength);
	if (tailLength > 0) fs.readSync(fileDescriptor, tail, 0, tailLength, tailOffset);

	return { prefix, tail };
}

function readEdgeBytesFromBuffer(content: Buffer): { prefix: Buffer; tail: Buffer } {
	const length = content.length;
	const prefixLength = Math.min(PROBE_BYTES, length);
	const tailLength = Math.min(PROBE_BYTES, length);
	return {
		prefix: Buffer.from(content.subarray(0, prefixLength)),
		tail: Buffer.from(content.subarray(length - tailLength)),
	};
}

function parseJsonlChunk<T>(text: string, target: T[], parseLine?: (line: string) => T | undefined): void {
	let start = text.charCodeAt(0) === 0xfeff ? 1 : 0;
	const length = text.length;
	while (start < length) {
		let end = text.indexOf("\n", start);
		if (end < 0) end = length;
		const line = text.slice(start, end).trim();
		start = end + 1;
		if (!line) continue;
		try {
			const parsed = parseLine ? parseLine(line) : (JSON.parse(line) as T);
			if (parsed !== undefined) target.push(parsed);
		} catch {
			// Skip truncated or torn lines from interrupted appends.
		}
	}
}

export function readJsonCached<T>(
	filePath: string,
	parse: (raw: string) => T,
	fallback: () => T,
): { value: T; generation: number; exists: boolean } {
	const currentStat = statFile(filePath);
	if (!currentStat) {
		state.json.delete(filePath);
		return { value: fallback(), generation: 0, exists: false };
	}
	const cached = state.json.get(filePath);
	if (cached && sameStat(cached.stat, currentStat)) {
		return { value: cached.value as T, generation: cached.generation, exists: true };
	}
	state.json.delete(filePath);
	const raw = readTextIfPresent(filePath);
	if (raw === null) return { value: fallback(), generation: 0, exists: false };
	let parsed: T;
	try {
		parsed = parse(raw);
	} catch {
		preserveCorrupt(filePath);
		return { value: fallback(), generation: 0, exists: false };
	}
	const generation = bumpGeneration();
	state.json.set(filePath, { stat: currentStat, generation, value: parsed });
	return { value: parsed, generation, exists: true };
}

export function writeJsonAtomicCached<T>(filePath: string, serialized: string, cachedValue?: T): number {
	const written = writeFileAtomic(filePath, serialized);
	const nextStat = statFile(filePath);
	const generation = bumpGeneration();
	if (nextStat && cachedValue !== undefined && nextStat.ino === written.ino) {
		state.json.set(filePath, { stat: nextStat, generation, value: cachedValue });
	} else {
		state.json.delete(filePath);
	}
	return generation;
}

export function readJsonlCached<T>(
	filePath: string,
	parseLine?: (line: string) => T | undefined,
): { entries: readonly T[]; generation: number; exists: boolean } {
	const currentStat = statFile(filePath);
	if (!currentStat) {
		state.jsonl.delete(filePath);
		return { entries: [], generation: 0, exists: false };
	}
	const cached = state.jsonl.get(filePath);
	if (cached && sameStat(cached.stat, currentStat)) {
		return { entries: cached.entries as T[], generation: cached.generation, exists: true };
	}

	const currentSize = Number(currentStat.size);
	if (
		cached &&
		cached.stat.ino === currentStat.ino &&
		currentStat.size > cached.stat.size &&
		cached.stat.size > 0n &&
		cached.tail[cached.tail.length - 1] === NEWLINE
	) {
		const previousSize = Number(cached.stat.size);
		const fileDescriptor = fs.openSync(filePath, "r");
		try {
			const previousPrefix = Buffer.allocUnsafe(cached.prefix.length);
			if (cached.prefix.length > 0) fs.readSync(fileDescriptor, previousPrefix, 0, cached.prefix.length, 0);
			const previousTail = Buffer.allocUnsafe(cached.tail.length);
			const previousTailOffset = Math.max(0, previousSize - cached.tail.length);
			if (cached.tail.length > 0) fs.readSync(fileDescriptor, previousTail, 0, cached.tail.length, previousTailOffset);

			if (previousPrefix.equals(cached.prefix) && previousTail.equals(cached.tail)) {
				const deltaLength = currentSize - previousSize;
				const deltaBuffer = Buffer.allocUnsafe(deltaLength);
				fs.readSync(fileDescriptor, deltaBuffer, 0, deltaLength, previousSize);
				parseJsonlChunk(deltaBuffer.toString("utf-8"), cached.entries as T[], parseLine);
				const edges = readEdgeBytes(fileDescriptor, currentSize);
				const generation = bumpGeneration();
				cached.stat = currentStat;
				cached.generation = generation;
				cached.prefix = edges.prefix;
				cached.tail = edges.tail;
				return { entries: cached.entries as T[], generation, exists: true };
			}
		} catch {
			// Fall back to a full read below.
		} finally {
			fs.closeSync(fileDescriptor);
		}
	}

	let rawBuffer: Buffer;
	try {
		rawBuffer = retryWhileBusy(() => fs.readFileSync(filePath));
	} catch (error) {
		state.jsonl.delete(filePath);
		if (isMissingFileError(error)) return { entries: [], generation: 0, exists: false };
		throw error;
	}
	const entries: T[] = [];
	parseJsonlChunk(rawBuffer.toString("utf-8"), entries, parseLine);
	const edges = readEdgeBytesFromBuffer(rawBuffer);
	const generation = bumpGeneration();
	state.jsonl.set(filePath, {
		stat: currentStat,
		generation,
		prefix: edges.prefix,
		tail: edges.tail,
		entries,
	});
	return { entries, generation, exists: true };
}

export function appendJsonlCached<T>(
	filePath: string,
	entry: T,
	serializedLine = `${JSON.stringify(entry)}
`,
): number {
	const beforeStat = statFile(filePath);
	const cached = state.jsonl.get(filePath);
	const { before, written } = appendJsonlText(filePath, serializedLine);
	const afterStat = statFile(filePath);
	const generation = bumpGeneration();

	const onlyThisAppend =
		afterStat &&
		cached &&
		beforeStat &&
		sameStat(cached.stat, beforeStat) &&
		BigInt(before) === beforeStat.size &&
		afterStat.ino === beforeStat.ino &&
		afterStat.size === beforeStat.size + BigInt(written.length);
	if (onlyThisAppend) {
		cached.entries.push(entry);
		cached.stat = afterStat;
		cached.generation = generation;
		if (cached.prefix.length < PROBE_BYTES) {
			const combinedPrefix = Buffer.concat([cached.prefix, written]);
			cached.prefix = combinedPrefix.subarray(0, Math.min(PROBE_BYTES, combinedPrefix.length));
		}
		const combinedTail = Buffer.concat([cached.tail, written]);
		cached.tail = combinedTail.subarray(Math.max(0, combinedTail.length - PROBE_BYTES));
		return generation;
	}

	state.jsonl.delete(filePath);
	return generation;
}

export function invalidateFileCache(filePath: string): void {
	state.json.delete(filePath);
	state.jsonl.delete(filePath);
}

export function clearAllFileCaches(): void {
	state.json.clear();
	state.jsonl.clear();
	state.epoch += 1;
	state.nextGeneration += 1;
}
