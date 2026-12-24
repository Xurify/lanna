import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import {
	assertNoSecrets,
	clearSlots,
	pickNextSlot,
	removeEntryNoFollow,
	syncNextSlot,
} from "../scripts/lib/desktop-sync.mjs";

const require = createRequire(import.meta.url);
const {
	activeSlotPath,
	readActiveSlot,
	readSlotStatus,
	resolveServerSelection,
	rollbackActiveSlot,
	writeActiveSlot,
	writeSlotStatus,
} = require("../electron/server-slot.cjs") as {
	activeSlotPath: (resourcesPath: string) => string;
	readActiveSlot: (resourcesPath: string) => {
		slot: string;
		generation: number;
		previousSlot: string;
		buildId: string | null;
	} | null;
	resolveServerSelection: (resourcesPath: string) => {
		slot: string;
		generation: number;
		entry: string;
	};
	rollbackActiveSlot: (
		resourcesPath: string,
		failedMeta: { slot: string; generation: number; previousSlot: string; version: string | null },
	) => { slot: string; generation: number; rolledBackFrom: string | null };
	writeActiveSlot: (resourcesPath: string, meta: Record<string, unknown>) => void;
	writeSlotStatus: (resourcesPath: string, status: Record<string, unknown>) => void;
	readSlotStatus: (resourcesPath: string) => Record<string, unknown> | null;
};

function makeTempDir(prefix: string) {
	return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function writeFiles(root: string, files: Record<string, string>) {
	for (const [relativePath, content] of Object.entries(files)) {
		const fullPath = path.join(root, relativePath);
		fs.mkdirSync(path.dirname(fullPath), { recursive: true });
		fs.writeFileSync(fullPath, content, "utf8");
	}
}

describe("electron/server-slot", () => {
	it("falls back to standalone when active-slot.json is missing, corrupt, or incomplete", () => {
		const resources = makeTempDir("lanna-slot-");
		try {
			const standaloneServer = path.join(resources, "server", "standalone", "server.js");
			fs.mkdirSync(path.dirname(standaloneServer), { recursive: true });
			fs.writeFileSync(standaloneServer, "// base\n");

			assert.equal(resolveServerSelection(resources).slot, "standalone");
			assert.equal(resolveServerSelection(resources).entry, standaloneServer);

			fs.writeFileSync(activeSlotPath(resources), "{not valid json");
			assert.equal(readActiveSlot(resources), null);
			assert.equal(resolveServerSelection(resources).slot, "standalone");

			writeActiveSlot(resources, { slot: "a", generation: 1, previousSlot: "standalone" });
			assert.equal(resolveServerSelection(resources).slot, "standalone");
		} finally {
			fs.rmSync(resources, { recursive: true, force: true });
		}
	});

	it("selects an active slot when server.js exists and rolls back to previousSlot", () => {
		const resources = makeTempDir("lanna-slot-");
		try {
			writeFiles(resources, {
				"server/standalone/server.js": "// base",
				"server/slots/a/server.js": "// slot a",
				"server/slots/b/server.js": "// slot b",
			});

			writeActiveSlot(resources, { slot: "a", generation: 2, buildId: "build-a", previousSlot: "standalone" });
			const selectedA = resolveServerSelection(resources);
			assert.equal(selectedA.slot, "a");
			assert.equal(selectedA.generation, 2);

			writeActiveSlot(resources, { slot: "b", generation: 3, buildId: "build-b", previousSlot: "a" });
			assert.equal(resolveServerSelection(resources).slot, "b");

			const rolled = rollbackActiveSlot(resources, {
				slot: "b",
				generation: 3,
				previousSlot: "a",
				version: "0.1.2",
			});
			assert.equal(rolled.slot, "a");
			assert.equal(rolled.generation, 4);
			assert.equal(rolled.rolledBackFrom, "b");
			assert.equal(resolveServerSelection(resources).slot, "a");

			writeSlotStatus(resources, { generation: 4, slot: "a", ok: true, port: 41234 });
			assert.deepEqual(readSlotStatus(resources), { generation: 4, slot: "a", ok: true, port: 41234 });
		} finally {
			fs.rmSync(resources, { recursive: true, force: true });
		}
	});
});

describe("desktop-sync A/B slots", () => {
	it("toggles slots and refuses secrets in a slot payload", () => {
		assert.equal(pickNextSlot(null), "a");
		assert.equal(pickNextSlot("standalone"), "a");
		assert.equal(pickNextSlot("a"), "b");
		assert.equal(pickNextSlot("b"), "a");

		const clean = makeTempDir("lanna-clean-");
		const dirty = makeTempDir("lanna-dirty-");
		try {
			writeFiles(clean, { "server.js": "// ok", "package.json": "{}" });
			assert.doesNotThrow(() => assertNoSecrets(clean));
			writeFiles(dirty, { "server.js": "// ok", "auth.json": "{}" });
			assert.throws(() => assertNoSecrets(dirty), /auth\.json/);
			removeEntryNoFollow(path.join(dirty, "auth.json"));
			writeFiles(dirty, { "chatgpt-credentials.json": "{}" });
			assert.throws(() => assertNoSecrets(dirty), /chatgpt-credentials\.json/);
		} finally {
			fs.rmSync(clean, { recursive: true, force: true });
			fs.rmSync(dirty, { recursive: true, force: true });
		}
	});

	it("delta-syncs .next into A/B slots with junctions, hardlinks, same-length content hashing, and safe pruning", async () => {
		const workspace = makeTempDir("lanna-slot-sync-");
		try {
			const repoRoot = path.join(workspace, "repo");
			const srcNextDir = path.join(repoRoot, ".next");
			const resourcesDir = path.join(workspace, "install", "resources");
			const standaloneDir = path.join(resourcesDir, "server", "standalone");
			const slotA = path.join(resourcesDir, "server", "slots", "a");
			const slotB = path.join(resourcesDir, "server", "slots", "b");

			writeFiles(standaloneDir, {
				"server.js": "// server",
				"package.json": '{"name":"lanna"}',
				"node_modules/next/index.js": "// next",
				"node_modules/@earendil-works/pi-agent-core/index.js": "// pi-agent-core",
				"public/logo.txt": "logo",
				"curriculum/slovak/world.json": "{}",
			});
			fs.mkdirSync(path.join(srcNextDir, "node_modules", "@earendil-works"), { recursive: true });
			fs.symlinkSync(
				path.join(standaloneDir, "node_modules", "@earendil-works", "pi-agent-core"),
				path.join(srcNextDir, "node_modules", "@earendil-works", "pi-agent-core-5d200ad36c59a00e"),
				process.platform === "win32" ? "junction" : "dir",
			);
			fs.symlinkSync(
				path.join(standaloneDir, "node_modules", "next"),
				path.join(srcNextDir, "node_modules", "shiki-43d062b67f27bbdc"),
				process.platform === "win32" ? "junction" : "dir",
			);
			writeFiles(srcNextDir, {
				BUILD_ID: "b1",
				"build-manifest.json": '{"v":1}',
				"server/app/page.js": "page v1",
				"server/app/api/review/build-manifest.json": "dead-per-route",
				"server/chunks/same.js": "MARK_1",
				"server/app/page.js.nft.json": "skip",
				"server/app/page.js.map": "skip",
				"static/chunks/abc123.js": "chunk-1",
				"static/chunks/old.js": "old-chunk",
			});

			const first = await syncNextSlot({
				repoRoot,
				srcNextDir,
				standaloneDir,
				destSlotDir: slotA,
				prevSlotDir: null,
			});
			assert.equal(first.copied, 6);
			assert.equal(fs.existsSync(path.join(slotA, ".next/server/app/page.js.nft.json")), false);
			assert.equal(fs.existsSync(path.join(slotA, ".next/server/app/page.js.map")), false);
			assert.equal(fs.existsSync(path.join(slotA, ".next/server/app/api/review/build-manifest.json")), false);
			assert.equal(fs.existsSync(path.join(slotA, "node_modules/next/index.js")), true);
			assert.equal(
				fs.existsSync(path.join(slotA, ".next/node_modules/@earendil-works/pi-agent-core-5d200ad36c59a00e/index.js")),
				true,
			);
			assert.equal(fs.existsSync(path.join(slotA, ".next/node_modules/shiki-43d062b67f27bbdc")), false);

			writeFiles(srcNextDir, {
				BUILD_ID: "b2",
				"build-manifest.json": '{"v":1}',
				"server/app/page.js": "page v2",
				"server/chunks/same.js": "MARK_2",
				"static/chunks/abc123.js": "chunk-1",
			});
			fs.rmSync(path.join(srcNextDir, "static/chunks/old.js"));

			const second = await syncNextSlot({
				repoRoot,
				srcNextDir,
				standaloneDir,
				destSlotDir: slotB,
				prevSlotDir: slotA,
			});
			assert.equal(second.copied, 3);
			assert.equal(second.linkedFromPrev, 2);
			assert.equal(fs.readFileSync(path.join(slotA, ".next/server/app/page.js"), "utf8"), "page v1");
			assert.equal(fs.readFileSync(path.join(slotB, ".next/server/app/page.js"), "utf8"), "page v2");
			assert.equal(fs.readFileSync(path.join(slotB, ".next/server/chunks/same.js"), "utf8"), "MARK_2");

			const staleResync = await syncNextSlot({
				repoRoot,
				srcNextDir,
				standaloneDir,
				destSlotDir: slotA,
				prevSlotDir: slotB,
			});
			assert.equal(staleResync.pruned, 1);
			assert.equal(fs.existsSync(path.join(slotA, ".next/static/chunks/old.js")), false);
			assert.equal(fs.readFileSync(path.join(slotB, ".next/server/app/page.js"), "utf8"), "page v2");
			assert.equal(fs.readFileSync(path.join(slotA, ".next/server/chunks/same.js"), "utf8"), "MARK_2");

			clearSlots(resourcesDir);
			assert.equal(fs.existsSync(path.join(standaloneDir, "node_modules/next/index.js")), true);
		} finally {
			removeEntryNoFollow(workspace);
		}
	});
});
