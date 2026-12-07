import { randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { processWide } from "../core/process-wide.ts";

// Windows answers a rename or read with EPERM, EBUSY or EACCES while another handle (an antivirus scan,
// the search indexer, a second writer's rename onto the same name) still holds the file. The handle
// goes away within milliseconds, so graceful-fs and write-file-atomic retry with backoff; this does the same.
const BUSY_CODES = new Set(["EPERM", "EBUSY", "EACCES"]);
const BUSY_RETRY_DELAYS_MS = [5, 10, 20, 40, 80, 160, 320];
// POSIX returns ENAMETOOLONG for filenames exceeding NAME_MAX (255 bytes), whereas Windows returns ENOENT.
const MISSING_CODES = new Set(["ENOENT", "ENOTDIR", "ENAMETOOLONG"]);

const state = processWide("store.atomicFile", () => ({
	tempCounter: 0,
	preserved: new Set<string>(),
	sleeper: new Int32Array(new SharedArrayBuffer(4)),
}));

function errorCode(error: unknown): string | undefined {
	return (error as NodeJS.ErrnoException | null)?.code;
}

export function isMissingFileError(error: unknown): boolean {
	const code = errorCode(error);
	return code !== undefined && MISSING_CODES.has(code);
}

function sleepSync(milliseconds: number): void {
	Atomics.wait(state.sleeper, 0, 0, milliseconds);
}

export function retryWhileBusy<T>(operation: () => T): T {
	for (let attempt = 0; ; attempt++) {
		try {
			return operation();
		} catch (error) {
			const code = errorCode(error);
			const delay = BUSY_RETRY_DELAYS_MS[attempt];
			if (code === undefined || !BUSY_CODES.has(code) || delay === undefined) throw error;
			sleepSync(delay);
		}
	}
}

/** Unique per write, also across worker threads, which share one process.pid. */
export function tempPathFor(file: string): string {
	state.tempCounter += 1;
	return `${file}.${process.pid}.${state.tempCounter}.${randomBytes(4).toString("hex")}.tmp`;
}

export function isTempFileName(name: string): boolean {
	return /\.\d+\.\d+\.[0-9a-f]{8}\.tmp$/.test(name) || /\.\d+\.tmp$/.test(name) || /\.tmp-\d+$/.test(name);
}

export interface AtomicWriteOptions {
	mode?: number;
}

/** Write a whole file so a reader sees the old bytes or the new ones, never a torn mix, and a crash
 *  or a laptop sleep mid-write leaves the old file in place. Returns the stat of what was written. */
export function writeFileAtomic(
	file: string,
	data: string | Uint8Array,
	options: AtomicWriteOptions = {},
): fs.BigIntStats {
	fs.mkdirSync(path.dirname(file), { recursive: true });
	const temp = tempPathFor(file);
	try {
		const descriptor = fs.openSync(temp, "wx", options.mode ?? 0o666);
		let written: fs.BigIntStats;
		try {
			fs.writeFileSync(descriptor, data);
			if (options.mode !== undefined) fs.fchmodSync(descriptor, options.mode);
			fs.fsyncSync(descriptor);
			written = fs.fstatSync(descriptor, { bigint: true });
		} finally {
			fs.closeSync(descriptor);
		}
		retryWhileBusy(() => fs.renameSync(temp, file));
		return written;
	} catch (error) {
		fs.rmSync(temp, { force: true });
		throw error;
	}
}

/** Like writeFileAtomic, but fails with EEXIST instead of replacing a file that is already there. */
export function writeFileAtomicNew(file: string, data: string | Uint8Array): void {
	fs.mkdirSync(path.dirname(file), { recursive: true });
	const temp = tempPathFor(file);
	try {
		const descriptor = fs.openSync(temp, "wx");
		try {
			fs.writeFileSync(descriptor, data);
			fs.fsyncSync(descriptor);
		} finally {
			fs.closeSync(descriptor);
		}
		try {
			retryWhileBusy(() => fs.linkSync(temp, file));
		} catch (error) {
			if (errorCode(error) === "EEXIST") throw error;
			// exFAT and FAT32 drives have no hard links.
			if (fs.existsSync(file))
				throw Object.assign(new Error(`EEXIST: file already exists, '${file}'`), { code: "EEXIST" });
			retryWhileBusy(() => fs.renameSync(temp, file));
		}
	} finally {
		fs.rmSync(temp, { force: true });
	}
}

const NEWLINE = 0x0a;

/** Append whole lines to a JSONL file. A line torn by an earlier crash is closed with a newline first,
 *  so it stays one broken line instead of swallowing the line appended after it. */
export function appendJsonlText(file: string, lines: string): { before: number; written: Buffer } {
	fs.mkdirSync(path.dirname(file), { recursive: true });
	const descriptor = retryWhileBusy(() => fs.openSync(file, "a+"));
	try {
		const before = fs.fstatSync(descriptor).size;
		let needsNewline = false;
		if (before > 0) {
			const last = Buffer.alloc(1);
			fs.readSync(descriptor, last, 0, 1, before - 1);
			needsNewline = last[0] !== NEWLINE;
		}
		const body = lines.endsWith("\n") ? lines : `${lines}\n`;
		const written = Buffer.from(needsNewline ? `\n${body}` : body, "utf-8");
		fs.writeSync(descriptor, written);
		return { before, written };
	} finally {
		fs.closeSync(descriptor);
	}
}

export function stripBom(text: string): string {
	return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

const strictUtf8 = new TextDecoder("utf-8", { fatal: true });

/** Read a file as text, or null when it is not there. Any other failure after the busy retries throws:
 *  answering "empty" for a file that is only locked would let the next write replace the learner's history.
 *  Bytes that are not UTF-8 read as U+FFFD, and the next write would make that loss permanent, so the
 *  original bytes are kept as a `.corrupt.<time>` copy first. */
export function readTextIfPresent(file: string): string | null {
	let bytes: Buffer;
	try {
		bytes = retryWhileBusy(() => fs.readFileSync(file));
	} catch (error) {
		if (isMissingFileError(error)) return null;
		throw error;
	}
	try {
		return stripBom(strictUtf8.decode(bytes));
	} catch {
		preserveCorrupt(file);
		return stripBom(bytes.toString("utf-8"));
	}
}

/** Keep a copy of a file that no longer parses, once per version, before anything can write over it. */
export function preserveCorrupt(file: string): string | null {
	let stat: fs.BigIntStats;
	let bytes: Buffer;
	try {
		stat = fs.statSync(file, { bigint: true });
		if (stat.size === 0n) return null;
		const key = `${file}\0${stat.ino}\0${stat.size}\0${stat.mtimeNs}`;
		if (state.preserved.has(key)) return null;
		bytes = fs.readFileSync(file);
		state.preserved.add(key);
	} catch {
		return null;
	}
	const directory = path.dirname(file);
	const prefix = `${path.basename(file)}.corrupt.`;
	try {
		for (const name of fs.readdirSync(directory)) {
			if (!name.startsWith(prefix)) continue;
			const existing = path.join(directory, name);
			if (fs.readFileSync(existing).equals(bytes)) return existing;
		}
	} catch {
		// An unreadable folder only means no earlier copy can be reused.
	}
	const stamp = new Date().toISOString().replace(/[:.]/g, "-");
	for (let attempt = 0; attempt < 100; attempt++) {
		const target = path.join(directory, `${prefix}${stamp}${attempt ? `-${attempt}` : ""}`);
		try {
			fs.writeFileSync(target, bytes, { flag: "wx" });
			console.warn(`[store] ${file} does not parse; kept a copy at ${target}`);
			return target;
		} catch (error) {
			if (errorCode(error) !== "EEXIST") return null;
		}
	}
	return null;
}

/** A JSON file's parsed value, the fallback when it is missing, and the fallback plus a kept
 *  `.corrupt.<time>` copy when it does not parse. */
export function readJsonFile<T>(file: string, parse: (value: unknown) => T, fallback: () => T): T {
	const text = readTextIfPresent(file);
	if (text === null) return fallback();
	try {
		return parse(JSON.parse(text));
	} catch {
		preserveCorrupt(file);
		return fallback();
	}
}

/** The parsed lines of a JSONL file; broken lines (a crash mid-append) are skipped. */
export function readJsonlFile<T>(file: string): T[] {
	const text = readTextIfPresent(file);
	if (text === null) return [];
	const entries: T[] = [];
	for (const line of text.split("\n")) {
		const trimmed = line.trim();
		if (!trimmed) continue;
		try {
			entries.push(JSON.parse(trimmed) as T);
		} catch {
			// A torn line from an interrupted append.
		}
	}
	return entries;
}
