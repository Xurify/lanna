/**
 * Chaos run for the stores, always inside a fresh temp folder (never the learner's data):
 * worker threads and child processes writing the same files at once, files corrupted the ways a
 * crash or a sync tool leaves them, and same-size rewrites racing the read cache.
 *
 * usage: bun scripts/fuzz-store.ts [--seed N] [--rounds N] [--workers N] [--processes N] [--ops N] [--keep]
 * Exits 1 on the first broken guarantee and prints the seed that reproduces it.
 */

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { Worker, isMainThread, workerData } from "node:worker_threads";
import { appendJsonlText, isTempFileName, retryWhileBusy } from "../src/store/atomic-file.ts";
import { appendJsonlCached, readJsonCached, readJsonlCached, writeJsonAtomicCached } from "../src/store/file-cache.ts";

const SCRIPT = fileURLToPath(import.meta.url);
const ROOT = path.resolve(path.dirname(SCRIPT), "..");
const FIXED_NOW = new Date("2026-12-01T09:00:00.000Z");

export function seededRandom(seed: number): () => number {
	let state = seed >>> 0;
	return () => {
		state = (state + 0x6d2b79f5) >>> 0;
		let t = state;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

/** Point this process at a new temp data folder before any store module loads. */
export function useScratchData(prefix = "lanna-fuzz-"): string {
	const scratch = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
	process.env.LANNA_DATA_DIR = scratch;
	process.env.LANNA_AUTH_FILE = path.join(scratch, "auth.json");
	process.env.LANNA_PROFILE = "slovak";
	return scratch;
}

function* walk(dir: string): Generator<string> {
	let entries: fs.Dirent[];
	try {
		entries = fs.readdirSync(dir, { withFileTypes: true });
	} catch {
		return;
	}
	for (const entry of entries) {
		const full = path.join(dir, entry.name);
		if (entry.isDirectory()) yield* walk(full);
		else if (entry.isFile()) yield full;
	}
}

export interface Integrity {
	jsonFiles: number;
	broken: string[];
	corruptCopies: string[];
	temps: string[];
}

/** What scripts/verify-data.mjs checks, plus the `.corrupt.` copies and unfinished temp files left behind. */
export function scanIntegrity(root: string): Integrity {
	const result: Integrity = { jsonFiles: 0, broken: [], corruptCopies: [], temps: [] };
	for (const file of walk(root)) {
		const name = path.basename(file);
		if (name.includes(".corrupt.")) result.corruptCopies.push(file);
		else if (isTempFileName(name) || name.endsWith(".part")) result.temps.push(file);
		else if (name.endsWith(".json")) {
			result.jsonFiles += 1;
			try {
				JSON.parse(fs.readFileSync(file, "utf-8").replace(/^﻿/, ""));
			} catch {
				result.broken.push(file);
			}
		} else if (name.endsWith(".jsonl")) {
			result.jsonFiles += 1;
			const lines = fs.readFileSync(file, "utf-8").split("\n");
			if (lines.some((line) => line.trim() && !parses(line))) result.broken.push(file);
		}
	}
	return result;
}

function parses(text: string): boolean {
	try {
		JSON.parse(text);
		return true;
	} catch {
		return false;
	}
}

// ─── Many writers on the same files ──────────────────────────

interface HammerJob {
	dir: string;
	worker: number;
	ops: number;
	seed: number;
}

interface HammerLine {
	worker: number;
	i: number;
}

function hammer(job: HammerJob): void {
	const random = seededRandom(job.seed + job.worker);
	const json = path.join(job.dir, "shared.json");
	const plain = path.join(job.dir, "shared.jsonl");
	const cached = path.join(job.dir, "cached.jsonl");
	for (let i = 0; i < job.ops; i++) {
		const value = { worker: job.worker, i, pad: "x".repeat(Math.floor(random() * 64)) };
		writeJsonAtomicCached(json, JSON.stringify(value), value);
		appendJsonlText(plain, `${JSON.stringify({ worker: job.worker, i })}\n`);
		appendJsonlCached<HammerLine>(cached, { worker: job.worker, i });
		const seen = readJsonCached(
			json,
			(raw) => JSON.parse(raw) as HammerLine | null,
			() => null,
		);
		if (seen.exists && seen.value === null) throw new Error(`worker ${job.worker} read a torn shared.json`);
	}
	const mine = readJsonlCached<HammerLine>(cached).entries.filter((line) => line.worker === job.worker);
	if (mine.length !== job.ops)
		throw new Error(`worker ${job.worker} sees ${mine.length} of its ${job.ops} cached appends`);
}

function checkHammered(dir: string, writers: number, ops: number): void {
	for (const name of ["shared.jsonl", "cached.jsonl"]) {
		const lines = fs.readFileSync(path.join(dir, name), "utf-8").split("\n").filter(Boolean);
		assert.equal(lines.length, writers * ops, `${name}: every append is one whole line`);
		const seen = new Set(lines.map((line) => JSON.stringify(JSON.parse(line) as HammerLine)));
		assert.equal(seen.size, writers * ops, `${name}: no append lost or doubled`);
	}
	const integrity = scanIntegrity(dir);
	assert.deepEqual(integrity.broken, [], "every file parses");
	assert.deepEqual(integrity.corruptCopies, [], "no reader ever saw a torn file");
	assert.deepEqual(integrity.temps, [], "no temp file is left behind");
}

/** Worker threads share one process.pid, so a pid-only temp name collides between them. */
export async function hammerWorkers(dir: string, workers: number, ops: number, seed: number): Promise<void> {
	fs.mkdirSync(dir, { recursive: true });
	await Promise.all(
		Array.from(
			{ length: workers },
			(_, worker) =>
				new Promise<void>((resolve, reject) => {
					const thread = new Worker(pathToFileURL(SCRIPT), {
						workerData: { dir, worker, ops, seed } satisfies HammerJob,
					});
					thread.once("error", reject);
					thread.once("exit", (code) =>
						code === 0 ? resolve() : reject(new Error(`worker ${worker} exited ${code}`)),
					);
				}),
		),
	);
	checkHammered(dir, workers, ops);
}

function runtime(): string[] {
	if (process.versions.bun) return [process.execPath];
	return [process.execPath, path.join(ROOT, "node_modules", "tsx", "dist", "cli.mjs")];
}

/** Separate processes on one data folder, the way the dev server and a script or a second tab's server share it. */
export async function hammerProcesses(base: string, processes: number, ops: number): Promise<void> {
	const [command, ...prefix] = runtime();
	await Promise.all(
		Array.from(
			{ length: processes },
			(_, child) =>
				new Promise<void>((resolve, reject) => {
					const proc = spawn(command!, [...prefix, SCRIPT, "--child", String(child), String(ops)], {
						cwd: ROOT,
						env: {
							...process.env,
							LANNA_DATA_DIR: base,
							LANNA_AUTH_FILE: path.join(base, "auth.json"),
							LANNA_PROFILE: "slovak",
							NODE_ENV: "test",
						},
						stdio: ["ignore", "inherit", "pipe"],
					});
					let errors = "";
					proc.stderr.on("data", (chunk: Buffer) => (errors += chunk.toString()));
					proc.once("error", reject);
					proc.once("exit", (code) =>
						code === 0 ? resolve() : reject(new Error(`child ${child} exited ${code}: ${errors.trim()}`)),
					);
				}),
		),
	);
	const { readWriting } = await import("../src/store/writing.ts");
	const { lineStore } = await import("../src/store/line.ts");
	assert.equal(readWriting().length, processes * ops, "writing log: no append lost across processes");
	assert.equal(lineStore.read().length, processes * ops, "line log: no append lost across processes");
	const integrity = scanIntegrity(base);
	assert.deepEqual(integrity.broken, [], "every file parses after the burst");
	assert.deepEqual(integrity.corruptCopies, [], "no process ever read a torn file");
	assert.deepEqual(integrity.temps, [], "no temp file is left behind");
}

async function childBurst(child: number, ops: number): Promise<void> {
	const { knownWordStore } = await import("../src/store/known-words.ts");
	const { appendWriting } = await import("../src/store/writing.ts");
	const { lineStore } = await import("../src/store/line.ts");
	const { targetLadderStore } = await import("../src/store/target-ladders.ts");
	const { chatStore } = await import("../src/store/chats.ts");
	const { progressStore } = await import("../src/store/progress.ts");
	const chat = chatStore.createChat(`burst ${child}`);
	for (let i = 0; i < ops; i++) {
		knownWordStore.markMany([{ slug: `p${child}-${i}`, lemma: "slovo" }], FIXED_NOW);
		appendWriting({ at: FIXED_NOW.toISOString(), child, i } as never);
		lineStore.append({ at: FIXED_NOW.toISOString(), child, i } as never);
		targetLadderStore.put(ladder(`p${child}`, i));
		progressStore.write(progressStore.read());
		chatStore.saveMessages(
			chat.id,
			Array.from({ length: (i % 5) + 1 }, (_, n) => message(`${child}-${i}-${n}`)),
		);
		if (chatStore.getChat(chat.id)?.messages.length !== (i % 5) + 1)
			throw new Error(`child ${child} cannot read back its own chat at op ${i}`);
	}
}

/** Within one process (the dev server) a read-modify-write store loses nothing, and every read sees the last write. */
export async function checkSequentialExact(profile: string, ops: number): Promise<void> {
	const { withProfile } = await import("../config.ts");
	const { knownWordStore } = await import("../src/store/known-words.ts");
	const { targetLadderStore } = await import("../src/store/target-ladders.ts");
	withProfile(profile, () => {
		for (let i = 0; i < ops; i++) {
			knownWordStore.markMany([{ slug: `slovo-${i}`, lemma: "slovo" }], FIXED_NOW);
			targetLadderStore.put(ladder(`seq${i % 7}`, i));
			assert.deepEqual(targetLadderStore.get("watch", `seq${i % 7}`), ladder(`seq${i % 7}`, i), `ladder round ${i}`);
		}
		const slugs = Object.keys(knownWordStore.read().words);
		assert.equal(slugs.filter((slug) => slug.startsWith("slovo-")).length, ops, "every marked word is kept");
	});
}

function ladder(targetId: string, round: number) {
	return {
		id: `watch:${targetId}`,
		kind: "watch",
		targetId,
		title: `round ${String(round % 10)}`,
		createdAt: FIXED_NOW.toISOString(),
		completedDays: { 0: round % 10 },
	} as never;
}

function message(id: string) {
	return { id, role: "user", parts: [{ type: "text", text: `chaos ${id}` }] } as never;
}

// ─── Read cache against same-size rewrites ───────────────────

/** Another program (an editor, a sync tool, a second server) writing the file without fsync, fast enough to stay
 *  within one timestamp tick. Half the rounds replace the file, half rewrite it in place. */
function outsideWrite(file: string, text: string, round: number): void {
	if (round % 2) return fs.writeFileSync(file, text);
	fs.writeFileSync(`${file}.outside`, text);
	retryWhileBusy(() => fs.renameSync(`${file}.outside`, file));
}

/** A same-size write by another program must not be answered from the read cache. Before the inode joined
 *  the stat signature, 45 of 2,000 replaces and 181 of 2,000 in-place rewrites read stale on Windows. */
export async function checkStaleCache(profile: string, rounds: number): Promise<void> {
	const { PATHS, withProfile } = await import("../config.ts");
	const { targetLadderStore } = await import("../src/store/target-ladders.ts");
	withProfile(profile, () => {
		const file = path.join(PATHS.data, "stale.json");
		for (let round = 0; round < rounds; round++) {
			const ours = { round: round % 10, by: "ours" };
			writeJsonAtomicCached(file, JSON.stringify(ours), ours);
			const theirs = { round: (round + 1) % 10, by: "them" };
			outsideWrite(file, JSON.stringify(theirs), round);
			const seen = readJsonCached(
				file,
				(raw) => JSON.parse(raw) as unknown,
				() => null,
			).value;
			assert.deepEqual(seen, theirs, `round ${round}: the cache answered with our write, not the file on disk`);
		}
		const ladders = path.join(PATHS.data, "target-ladders.json");
		for (let round = 0; round < rounds; round++) {
			targetLadderStore.write({ ladders: { "watch:stale": ladder("stale", round) } });
			const theirs = ladder("stale", round + 1);
			outsideWrite(ladders, JSON.stringify({ ladders: { "watch:stale": theirs } }, null, 2), round);
			assert.deepEqual(targetLadderStore.read().ladders["watch:stale"], theirs, `ladder round ${round}: stale`);
		}
	});
}

// ─── Files a crash leaves behind ─────────────────────────────

export const CORRUPTIONS = ["truncated", "empty", "bom", "invalid-utf8", "garbage", "leftover-temp"] as const;
export type Corruption = (typeof CORRUPTIONS)[number];

export interface StoreCase {
	name: string;
	kind: "json" | "jsonl";
	file(): string;
	read(): unknown;
	write(round: number): void;
	/** False for records that cannot be written again once lost (a chat keeps its id only from creation). */
	rewritable?: boolean;
}

export async function loadStoreCases(): Promise<StoreCase[]> {
	const { PATHS, SETTINGS_FILE } = await import("../config.ts");
	const { reviewStore } = await import("../src/store/review.ts");
	const { progressStore, emptyProgress } = await import("../src/store/progress.ts");
	const { knownWordStore } = await import("../src/store/known-words.ts");
	const { readSettings, writeSettings } = await import("../src/store/settings.ts");
	const { targetLadderStore } = await import("../src/store/target-ladders.ts");
	const { catchStore } = await import("../src/store/catch-mistake.ts");
	const { missNoteStore } = await import("../src/store/miss-notes.ts");
	const { watchRepStore } = await import("../src/store/watch-reps.ts");
	const { notesStore } = await import("../src/store/notes.ts");
	const { islandStore } = await import("../src/store/islands.ts");
	const { placementStore } = await import("../src/store/placement.ts");
	const { sheetPracticeStore } = await import("../src/store/sheet-practice.ts");
	const { speakStore, fluencyStore } = await import("../src/store/speak.ts");
	const { speakingStore } = await import("../src/store/speaking.ts");
	const { chatStore } = await import("../src/store/chats.ts");
	const { lineStore } = await import("../src/store/line.ts");
	const { readWriting, appendWriting } = await import("../src/store/writing.ts");
	const { appendChatAnswer, chatAnswersFile, readChatAnswers } = await import("../src/store/chat-answers.ts");
	const at = FIXED_NOW.toISOString();
	let chatId = "";
	return [
		{
			name: "review cards",
			kind: "json",
			file: () => path.join(PATHS.review, "cards.json"),
			read: () => reviewStore.readCards(),
			write: (round) => reviewStore.writeCards({ [`card-${round}`]: { id: `card-${round}`, due: at } as never }),
		},
		{
			name: "progress",
			kind: "json",
			file: () => path.join(PATHS.data, "progress.json"),
			read: () => progressStore.read(),
			write: (round) => progressStore.write({ ...emptyProgress(), xp: round + 1 } as never),
		},
		{
			name: "known words",
			kind: "json",
			file: () => path.join(PATHS.data, "known.json"),
			read: () => knownWordStore.read(),
			write: (round) => void knownWordStore.markMany([{ slug: `slovo-${round}`, lemma: "slovo" }], FIXED_NOW),
		},
		{
			name: "settings",
			kind: "json",
			file: () => SETTINGS_FILE,
			read: () => readSettings(),
			write: (round) => void writeSettings({ version: 1, appearance: { readingSize: 12 + (round % 12) } }),
		},
		{
			name: "target ladders",
			kind: "json",
			file: () => path.join(PATHS.data, "target-ladders.json"),
			read: () => targetLadderStore.read(),
			write: (round) => targetLadderStore.put(ladder(`t${round}`, round)),
		},
		{
			name: "catch the mistake",
			kind: "json",
			file: () => path.join(PATHS.data, "catch-mistake.json"),
			read: () => catchStore.read(),
			write: (round) => catchStore.write({ items: [{ id: `c${round}`, at } as never] }),
		},
		{
			name: "miss notes",
			kind: "json",
			file: () => path.join(PATHS.data, "miss-notes.json"),
			read: () => missNoteStore.read(),
			write: (round) => missNoteStore.put({ key: `k${round}`, note: "ženy, not žene", at } as never),
		},
		{
			name: "watch reps",
			kind: "json",
			file: () => path.join(PATHS.data, "watch-reps.json"),
			read: () => watchRepStore.read(),
			write: (round) => watchRepStore.write({ lines: [{ id: `w${round}`, text: "Dobrý deň" } as never] }),
		},
		{
			name: "notes",
			kind: "json",
			file: () => path.join(PATHS.data, "notes.json"),
			read: () => notesStore.read(),
			write: (round) => notesStore.write({ notes: [{ id: `n${round}`, text: "čaj", at } as never] }),
		},
		{
			name: "island",
			kind: "json",
			file: () => path.join(PATHS.islands, "chaos.json"),
			read: () => islandStore.get("chaos"),
			write: (round) => islandStore.put({ id: "chaos", title: `ostrov ${round}` } as never),
		},
		{
			name: "placement session",
			kind: "json",
			file: () => path.join(PATHS.placement, "chaos.json"),
			read: () => placementStore.get("chaos"),
			write: (round) => placementStore.put({ id: "chaos", round } as never),
		},
		{
			name: "sheet practice",
			kind: "json",
			file: () => path.join(PATHS.cheatsheets, "practice", "chaos.json"),
			read: () => sheetPracticeStore.read("chaos"),
			write: (round) => sheetPracticeStore.write("chaos", { [`row-${round}`]: { heard: round } } as never),
		},
		{
			name: "speak session",
			kind: "json",
			file: () => path.join(PATHS.speak, "chaos.json"),
			read: () => speakStore.get("chaos"),
			write: (round) => speakStore.put({ id: "chaos", turns: [], round } as never),
		},
		{
			name: "speaking report",
			kind: "json",
			file: () => path.join(PATHS.data, "speaking", "chaos.json"),
			read: () => speakingStore.get("chaos"),
			write: (round) => speakingStore.put({ id: "chaos", at, round } as never),
		},
		{
			name: "chat",
			kind: "json",
			rewritable: false,
			file: () => path.join(PATHS.chats, `${chatId}.json`),
			read: () => (chatId ? chatStore.getChat(chatId) : null),
			write: () => {
				chatId = chatStore.createChat("chaos").id;
				chatStore.saveMessages(chatId, [message("hello")]);
			},
		},
		{
			name: "review log",
			kind: "jsonl",
			file: () => path.join(PATHS.review, "log.jsonl"),
			read: () => reviewStore.readLog(),
			write: (round) => reviewStore.appendLog({ id: `card-${round}`, at, rating: 3 } as never),
		},
		{
			name: "line log",
			kind: "jsonl",
			file: () => path.join(PATHS.line, "log.jsonl"),
			read: () => lineStore.read(),
			write: (round) => lineStore.append({ at, round } as never),
		},
		{
			name: "chat answers",
			kind: "jsonl",
			file: () => chatAnswersFile(),
			read: () => readChatAnswers(),
			write: (round) => appendChatAnswer({ at, round } as never),
		},
		{
			name: "writing",
			kind: "jsonl",
			file: () => PATHS.writing,
			read: () => readWriting(),
			write: (round) => appendWriting({ at, round } as never),
		},
		{
			name: "fluency log",
			kind: "jsonl",
			file: () => path.join(PATHS.fluency, "log.jsonl"),
			read: () => fluencyStore.list(),
			write: (round) => fluencyStore.append({ at, round } as never),
		},
		{
			name: "sheet listen log",
			kind: "jsonl",
			file: () => path.join(PATHS.cheatsheets, "practice", "log.jsonl"),
			read: () => sheetPracticeStore.readLog(),
			write: (round) => sheetPracticeStore.appendLog({ at, round } as never),
		},
		{
			name: "speaking index",
			kind: "jsonl",
			file: () => path.join(PATHS.data, "speaking", "index.jsonl"),
			read: () => speakingStore.index(),
			write: (round) => speakingStore.addIndex({ id: `s${round}`, at } as never),
		},
	];
}

function corruptCopiesOf(file: string): string[] {
	const dir = path.dirname(file);
	const prefix = `${path.basename(file)}.corrupt.`;
	try {
		return fs
			.readdirSync(dir)
			.filter((name) => name.startsWith(prefix))
			.map((name) => path.join(dir, name));
	} catch {
		return [];
	}
}

/** Swap the file for new bytes the way a crash, a sync tool or an editor does: a new file, not an in-place edit. */
function replaceBytes(file: string, bytes: Buffer): void {
	fs.rmSync(file, { force: true });
	fs.writeFileSync(file, bytes);
}

function corrupted(original: Buffer, corruption: Corruption, random: () => number): Buffer {
	switch (corruption) {
		case "truncated":
			return original.subarray(0, Math.max(1, Math.floor(original.length * (0.2 + random() * 0.6))));
		case "empty":
			return Buffer.alloc(0);
		case "bom":
			return Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), original]);
		case "invalid-utf8": {
			const at = Math.floor(original.length / 2);
			return Buffer.concat([original.subarray(0, at), Buffer.from([0xff, 0xc3, 0x28]), original.subarray(at)]);
		}
		case "garbage":
			return Buffer.from(Array.from({ length: original.length + 7 }, () => Math.floor(random() * 256)));
		case "leftover-temp":
			return original;
	}
}

/** Write a record, break its file one way, read it back, then write again: the read never throws, a file that
 *  does not parse is kept as a `.corrupt.` copy before anything replaces it, and the next write works. */
export function checkJsonCorruption(
	store: StoreCase,
	corruption: Corruption,
	round: number,
	random: () => number,
): void {
	const label = `${store.name} / ${corruption}`;
	fs.rmSync(store.file(), { force: true });
	const empty = structuredClone(store.read());
	store.write(round);
	const file = store.file();
	const written = structuredClone(store.read());
	assert.notDeepEqual(written, empty, `${label}: the write is visible`);
	const original = fs.readFileSync(file);
	const before = corruptCopiesOf(file).length;
	const bytes = corrupted(original, corruption, random);
	if (corruption === "leftover-temp") {
		fs.writeFileSync(`${file}.4242.tmp`, original.subarray(0, 3));
		fs.writeFileSync(`${file}.4242.9.deadbeef.tmp`, "{");
	} else {
		replaceBytes(file, bytes);
	}
	const after = structuredClone(store.read());
	const copies = corruptCopiesOf(file);
	switch (corruption) {
		case "bom":
		case "leftover-temp":
			assert.deepEqual(after, written, `${label}: still reads the record`);
			assert.equal(copies.length, before, `${label}: nothing was corrupt`);
			break;
		case "empty":
			assert.deepEqual(after, empty, `${label}: an empty file reads as no record`);
			assert.equal(copies.length, before, `${label}: an empty file has nothing to keep`);
			break;
		case "invalid-utf8":
			assert.equal(copies.length, before + 1, `${label}: the original bytes are kept`);
			break;
		case "truncated":
		case "garbage":
			assert.deepEqual(after, empty, `${label}: reads as no record`);
			assert.equal(copies.length, before + 1, `${label}: the broken file is kept`);
			break;
	}
	if (copies.length > before) {
		const kept = copies.find((copy) => fs.readFileSync(copy).equals(bytes));
		assert.ok(kept, `${label}: the copy holds the exact broken bytes`);
	}
	if (store.rewritable === false) return;
	store.write(round);
	assert.deepEqual(store.read(), written, `${label}: the next write lands`);
	assert.ok(parses(fs.readFileSync(file, "utf-8").replace(/^﻿/, "")), `${label}: the file parses again`);
}

/** A crash mid-append leaves half a line with no newline: it is skipped, and it never swallows the next entry. */
export function checkJsonlCorruption(store: StoreCase, round: number): void {
	const label = `${store.name} / torn line`;
	fs.rmSync(store.file(), { force: true });
	store.write(round);
	store.write(round + 1);
	const whole = structuredClone(store.read()) as unknown[];
	assert.equal(whole.length, 2, `${label}: both entries read`);
	fs.appendFileSync(store.file(), '{"torn": "half a li');
	assert.deepEqual(store.read(), whole, `${label}: the torn line is skipped`);
	store.write(round + 2);
	const next = structuredClone(store.read()) as unknown[];
	assert.equal(next.length, 3, `${label}: the entry after the torn line is read`);
	assert.deepEqual(next.slice(0, 2), whole, `${label}: earlier entries stay`);
	const withBom = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), fs.readFileSync(store.file())]);
	replaceBytes(store.file(), withBom);
	assert.deepEqual(store.read(), next, `${label}: a byte-order mark is not a broken line`);
}

// ─── Command line ────────────────────────────────────────────

function option(name: string, fallback: number): number {
	const at = process.argv.indexOf(`--${name}`);
	if (at === -1) return fallback;
	const value = Number(process.argv[at + 1]);
	if (!Number.isFinite(value)) throw new Error(`--${name} needs a number`);
	return value;
}

async function main(): Promise<void> {
	const seed = option("seed", Date.now() % 1_000_000);
	const rounds = option("rounds", 120);
	const workers = option("workers", 4);
	const processes = option("processes", 3);
	const ops = option("ops", 150);
	const keep = process.argv.includes("--keep");
	const scratch = useScratchData();
	const started = performance.now();
	console.log(`fuzz-store seed ${seed} in ${scratch}`);
	try {
		await hammerWorkers(path.join(scratch, "threads"), workers, ops, seed);
		console.log(`  ${workers} threads × ${ops} writes, appends and reads: ok`);
		await hammerProcesses(scratch, processes, Math.ceil(ops / 3));
		console.log(`  ${processes} processes × ${Math.ceil(ops / 3)} store bursts: ok`);
		const { withProfile } = await import("../config.ts");
		const { clearAllFileCaches } = await import("../src/store/file-cache.ts");
		await checkStaleCache("chaos-stale", rounds * 5);
		console.log(`  ${rounds * 5} same-size rewrites against the read cache: ok`);
		await checkSequentialExact("chaos-exact", ops * 3);
		console.log(`  ${ops * 3} read-modify-writes in one process, none lost: ok`);
		const random = seededRandom(seed);
		const cases = await loadStoreCases();
		for (let round = 0; round < rounds; round++) {
			const store = cases[Math.floor(random() * cases.length)]!;
			clearAllFileCaches();
			withProfile(`chaos-${round}`, () => {
				if (store.kind === "jsonl") checkJsonlCorruption(store, round);
				else checkJsonCorruption(store, CORRUPTIONS[Math.floor(random() * CORRUPTIONS.length)]!, round, random);
			});
		}
		console.log(`  ${rounds} corruption rounds over ${cases.length} stores: ok`);
		console.log(`fuzz-store passed in ${Math.round(performance.now() - started)} ms`);
	} catch (error) {
		console.error(`fuzz-store FAILED (rerun with --seed ${seed} --keep):`);
		console.error(error);
		process.exitCode = 1;
	} finally {
		if (keep) console.log(`kept ${scratch}`);
		else fs.rmSync(scratch, { recursive: true, force: true });
	}
}

if (!isMainThread) {
	hammer(workerData as HammerJob);
} else if (process.argv[2] === "--child") {
	await childBurst(Number(process.argv[3]), Number(process.argv[4]));
} else if (process.argv[1] && path.resolve(process.argv[1]) === SCRIPT) {
	await main();
}
