/**
 * The data folder under crashes, sync tools and two writers at once, always in a temp folder:
 * every store survives every way a file breaks, writers on the same file lose nothing, and a backup
 * restored into an empty folder gives back every file and every record of every language.
 */

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import type { BackupFile, Bucket } from "../src/server/cloud-backup.ts";

const DATA = fs.mkdtempSync(path.join(os.tmpdir(), "lanna-resilience-"));
const ELSEWHERE = fs.mkdtempSync(path.join(os.tmpdir(), "lanna-resilience-out-"));
process.env.LANNA_DATA_DIR = DATA;
process.env.LANNA_AUTH_FILE = path.join(DATA, "auth.json");
process.env.LANNA_PROFILE = "slovak";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const fuzz = await import("../scripts/fuzz-store.ts");
const { PATHS, withProfile } = await import("../config.ts");
const { clearAllFileCaches } = await import("../src/store/file-cache.ts");
const { isTempFileName } = await import("../src/store/atomic-file.ts");
const { startBackup } = await import("../src/server/backup.ts");
const { writeBackupPlace } = await import("../src/store/backup-place.ts");
const { localFiles, pull, pullPlan } = await import("../src/server/cloud-backup.ts");
const { folderBucket } = await import("../src/server/folder-backup.ts");
const { migrateMediaLibraries } = await import("../src/store/media-directory.ts");
const { reviewStore } = await import("../src/store/review.ts");
const { progressStore, emptyProgress } = await import("../src/store/progress.ts");
const { knownWordStore } = await import("../src/store/known-words.ts");
const { chatStore } = await import("../src/store/chats.ts");
const { readWriting, appendWriting } = await import("../src/store/writing.ts");
const { lineStore } = await import("../src/store/line.ts");
const { targetLadderStore } = await import("../src/store/target-ladders.ts");
const { notesStore } = await import("../src/store/notes.ts");

after(() => {
	fs.rmSync(DATA, { recursive: true, force: true });
	fs.rmSync(ELSEWHERE, { recursive: true, force: true });
});

const LANGUAGES = ["slovak", "russian", "estonian"] as const;
const AT = "2026-12-01T09:00:00.000Z";

function md5(data: Uint8Array): string {
	return createHash("md5").update(data).digest("hex");
}

function filesUnder(dir: string): string[] {
	if (!fs.existsSync(dir)) return [];
	return fs
		.readdirSync(dir, { recursive: true, withFileTypes: true })
		.filter((entry) => entry.isFile())
		.map((entry) => path.relative(dir, path.join(entry.parentPath, entry.name)).split(path.sep).join("/"));
}

function unfinished(files: string[]): string[] {
	return files.filter((file) => isTempFileName(path.basename(file)) || file.endsWith(".part"));
}

function memoryBucket(seed: Record<string, string>): { bucket: Bucket } {
	const objects = new Map<string, Buffer>(Object.entries(seed).map(([key, text]) => [key, Buffer.from(text)]));
	return {
		bucket: {
			async list(): Promise<BackupFile[]> {
				return [...objects].map(([file, data]) => ({ path: file, size: data.length, md5: md5(data) }));
			},
			async put(file, data) {
				objects.set(file, data);
			},
			async get(file) {
				const data = objects.get(file);
				if (!data) throw new Error(`no ${file}`);
				return data;
			},
		},
	};
}

describe("a broken file", () => {
	it("never throws, keeps a .corrupt copy of anything it cannot parse, and takes the next write", async () => {
		const cases = await fuzz.loadStoreCases();
		const random = fuzz.seededRandom(20261207);
		let round = 0;
		for (const store of cases.filter((c) => c.kind === "json")) {
			for (const corruption of fuzz.CORRUPTIONS) {
				clearAllFileCaches();
				withProfile(`matrix-${round}`, () => fuzz.checkJsonCorruption(store, corruption, round, random));
				round += 1;
			}
		}
		assert.equal(round, 15 * fuzz.CORRUPTIONS.length);
	});

	it("loses only the torn last line of a log, never the line written after it", async () => {
		const cases = await fuzz.loadStoreCases();
		let round = 0;
		for (const store of cases.filter((c) => c.kind === "jsonl")) {
			clearAllFileCaches();
			withProfile(`torn-${round}`, () => fuzz.checkJsonlCorruption(store, round));
			round += 1;
		}
		assert.equal(round, 7);
	});
});

describe("many writers on one file", () => {
	it(
		"worker threads, which share one pid, never collide on a temp file or drop an append",
		{ timeout: 60_000 },
		async () => {
			await fuzz.hammerWorkers(path.join(ELSEWHERE, "threads"), 4, 60, 7);
		},
	);

	it("a same-size rewrite by another writer is never answered from the read cache", { timeout: 60_000 }, async () => {
		await fuzz.checkStaleCache("stale", 1000);
	});

	it("one process loses no read-modify-write", { timeout: 60_000 }, async () => {
		await fuzz.checkSequentialExact("exact", 200);
	});

	it("the chaos script passes in its own temp folder, child processes included", { timeout: 150_000 }, () => {
		const command = process.versions.bun
			? [process.execPath]
			: [process.execPath, path.join(ROOT, "node_modules", "tsx", "dist", "cli.mjs")];
		const run = spawnSync(
			command[0]!,
			[...command.slice(1), "scripts/fuzz-store.ts", "--seed", "42", "--rounds", "40", "--ops", "30"],
			{ cwd: ROOT, encoding: "utf-8", env: { ...process.env, LANNA_DATA_DIR: "" }, timeout: 120_000 },
		);
		assert.equal(run.status, 0, `${run.stdout}\n${run.stderr}`);
		assert.match(run.stdout, /fuzz-store passed/);
	});
});

interface ProfileRecords {
	cards: unknown;
	progress: unknown;
	known: unknown;
	chat: unknown;
	writing: unknown;
	line: unknown;
	ladders: unknown;
	notes: unknown;
	media: string;
}

function chatIdFor(language: string): string {
	return withProfile(language, () => chatStore.listChats().find((chat) => chat.title === `chat ${language}`)!.id);
}

function records(language: string): ProfileRecords {
	clearAllFileCaches();
	return withProfile(language, () => ({
		cards: reviewStore.readCards(),
		progress: progressStore.read(),
		known: knownWordStore.read(),
		chat: chatStore.getChat(chatIdFor(language)),
		writing: readWriting(),
		line: lineStore.read(),
		ladders: targetLadderStore.read(),
		notes: notesStore.read(),
		media: fs.readFileSync(path.join(PATHS.media, "audio", "clip.mp3"), "utf-8"),
	}));
}

function fill(language: string, index: number): void {
	withProfile(language, () => {
		reviewStore.writeCards({ [`${language}-card`]: { id: `${language}-card`, due: AT } as never });
		progressStore.write({ ...emptyProgress(), xp: 100 + index } as never);
		knownWordStore.markMany(
			[
				{ slug: `${language}-a`, lemma: "a" },
				{ slug: `${language}-b`, lemma: "b" },
			],
			new Date(AT),
		);
		const chat = chatStore.createChat(`chat ${language}`);
		chatStore.saveMessages(chat.id, [
			{ id: "m1", role: "user", parts: [{ type: "text", text: `${language} ahoj` }] } as never,
		]);
		appendWriting({ at: AT, text: `${language} píšem` } as never);
		lineStore.append({ at: AT, language } as never);
		targetLadderStore.put({
			id: `watch:${language}`,
			kind: "watch",
			targetId: language,
			title: language,
			createdAt: AT,
			completedDays: {},
		});
		notesStore.write({ notes: [{ id: `${language}-note`, text: "ženy", at: AT } as never] });
		fs.mkdirSync(path.join(PATHS.media, "audio"), { recursive: true });
		fs.writeFileSync(path.join(PATHS.media, "audio", "clip.mp3"), `${language} audio`);
	});
}

describe("backup, wipe, restore", () => {
	it(
		"gives back every file and every record of all three languages, and no unfinished write",
		{ timeout: 120_000 },
		async () => {
			for (const entry of fs.readdirSync(DATA)) fs.rmSync(path.join(DATA, entry), { recursive: true, force: true });
			clearAllFileCaches();
			const folder = path.join(ELSEWHERE, "backup");
			fs.mkdirSync(folder, { recursive: true });
			assert.equal(PATHS.base, DATA);
			LANGUAGES.forEach((language, index) => fill(language, index));
			const slovakData = withProfile("slovak", () => PATHS.data);
			fs.writeFileSync(path.join(slovakData, "progress.json.4242.1.cafebabe.tmp"), "{");
			fs.writeFileSync(path.join(slovakData, "notes.json.part"), "{");
			fs.writeFileSync(path.join(slovakData, "known.json.corrupt.2026-12-01T09-00-00-000Z"), "{ kept");

			const before = Object.fromEntries(LANGUAGES.map((language) => [language, records(language)]));
			const files = await localFiles(PATHS.base);
			assert.deepEqual(unfinished(files.map((file) => file.path)), [], "an unfinished write is never backed up");
			assert.ok(
				files.some((file) => file.path.includes(".corrupt.")),
				"a kept broken copy is backed up",
			);

			const bucket = folderBucket(folder);
			writeBackupPlace({ folder, bucket: false });
			const upload = await startBackup("upload", "folder", { buckets: { folder: bucket } });
			assert.equal(upload.error, undefined);
			assert.equal(upload.failed, 0);
			assert.equal(upload.done, files.length);
			assert.deepEqual(unfinished(filesUnder(folder)), [], "the backup folder holds no temp file");

			for (const entry of fs.readdirSync(DATA)) fs.rmSync(path.join(DATA, entry), { recursive: true, force: true });
			clearAllFileCaches();
			assert.deepEqual(await localFiles(PATHS.base), []);

			writeBackupPlace({ folder, bucket: false });
			const restore = await startBackup("restore", "folder", { buckets: { folder: bucket } });
			assert.equal(restore.error, undefined);
			assert.equal(restore.failed, 0);
			assert.equal(restore.done, files.length);
			assert.deepEqual(await localFiles(PATHS.base), files, "every file comes back byte for byte");
			assert.deepEqual(unfinished(filesUnder(DATA)), [], "a restore leaves no temp file");
			for (const language of LANGUAGES) assert.deepEqual(records(language), before[language], `${language} records`);
		},
	);

	it("a restore skips unfinished uploads and moves the old videos/ prefix to media/", async () => {
		const root = fs.mkdtempSync(path.join(ELSEWHERE, "pull-"));
		const { bucket } = memoryBucket({
			"profiles/slovak/notes.json": '{"notes":[]}',
			"profiles/slovak/notes.json.part": "{",
			"profiles/slovak/known.json.77.3.0badf00d.tmp": "{",
			"profiles/slovak/videos/audio/old.mp3": "legacy audio",
		});
		const plan = pullPlan(await localFiles(root), await bucket.list());
		assert.deepEqual(plan.download.map((file) => file.path).sort(), [
			"profiles/slovak/notes.json",
			"profiles/slovak/videos/audio/old.mp3",
		]);
		assert.deepEqual(await pull(root, bucket, plan.download, () => {}), []);
		assert.deepEqual(filesUnder(root).sort(), ["profiles/slovak/media/audio/old.mp3", "profiles/slovak/notes.json"]);
	});

	it("a restore never overwrites a file that appeared here after it planned", async () => {
		const root = fs.mkdtempSync(path.join(ELSEWHERE, "race-"));
		const { bucket } = memoryBucket({ "profiles/slovak/progress.json": '{"xp":1}' });
		const plan = pullPlan([], await bucket.list());
		fs.mkdirSync(path.join(root, "profiles", "slovak"), { recursive: true });
		fs.writeFileSync(path.join(root, "profiles", "slovak", "progress.json"), '{"xp":999}');
		const failed = await pull(root, bucket, plan.download, () => {});
		assert.equal(failed.length, 1);
		assert.equal(fs.readFileSync(path.join(root, "profiles", "slovak", "progress.json"), "utf-8"), '{"xp":999}');
		assert.deepEqual(filesUnder(root), ["profiles/slovak/progress.json"], "no temp file is left");
	});
});

describe("replaying an old data folder", () => {
	it("moves videos/ into media/ once, keeps both copies' files, and is a no-op the second time", () => {
		const root = fs.mkdtempSync(path.join(ELSEWHERE, "legacy-"));
		const write = (file: string, text: string) => {
			fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
			fs.writeFileSync(path.join(root, file), text);
		};
		write("profiles/slovak/videos/a/same.mp3", "same");
		write("profiles/slovak/media/a/same.mp3", "same");
		write("profiles/slovak/videos/b/only-old.mp3", "old");
		write("profiles/russian/videos/c.mp3", "russian");
		assert.deepEqual(migrateMediaLibraries(root).sort(), ["russian", "slovak"]);
		assert.deepEqual(migrateMediaLibraries(root), []);
		assert.deepEqual(filesUnder(root).sort(), [
			"profiles/russian/media/c.mp3",
			"profiles/slovak/media/a/same.mp3",
			"profiles/slovak/media/b/only-old.mp3",
		]);
	});

	it("stops before moving anything when the old and new copy of a file differ", () => {
		const root = fs.mkdtempSync(path.join(ELSEWHERE, "conflict-"));
		fs.mkdirSync(path.join(root, "profiles/slovak/videos"), { recursive: true });
		fs.mkdirSync(path.join(root, "profiles/slovak/media"), { recursive: true });
		fs.writeFileSync(path.join(root, "profiles/slovak/videos/x.mp3"), "old");
		fs.writeFileSync(path.join(root, "profiles/slovak/media/x.mp3"), "new");
		assert.throws(() => migrateMediaLibraries(root), /conflicting paths/);
		assert.deepEqual(filesUnder(root).sort(), ["profiles/slovak/media/x.mp3", "profiles/slovak/videos/x.mp3"]);
	});

	it("verify-data reads every file the stores write and names a torn log line", () => {
		const root = fs.mkdtempSync(path.join(ELSEWHERE, "verify-"));
		LANGUAGES.forEach((language, index) => fill(language, index));
		for (const language of LANGUAGES)
			fs.cpSync(path.join(DATA, "profiles", language), path.join(root, "profiles", language), { recursive: true });
		const verify = (dir: string) =>
			spawnSync("node", ["scripts/verify-data.mjs", dir], { cwd: ROOT, encoding: "utf-8" });
		const clean = verify(root);
		assert.equal(clean.status, 0, clean.stderr);
		assert.match(clean.stdout, /# [1-9]\d* JSON files read, 0 with problems/);
		fs.appendFileSync(path.join(root, "profiles", "slovak", "line", "log.jsonl"), '{"torn":');
		const torn = verify(root);
		assert.match(torn.stdout, /profiles\/slovak\/line\/log\.jsonl\tjsonl\t1/);
		assert.match(torn.stdout, /1 with problems/);
	});
});
