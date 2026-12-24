import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, test } from "node:test";
import {
	applySync,
	assetsStamp,
	depsStamp,
	fullInstallReason,
	packagingStamp,
	planSync,
	readStamp,
	stageSync,
	treeHashes,
	writeStamp,
} from "../scripts/lib/desktop-sync.mjs";

const ROOT = path.resolve(import.meta.dirname, "..");
let dir = "";
let built = "";
let resources = "";

const put = (root: string, file: string, text: string) => {
	fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
	fs.writeFileSync(path.join(root, file), text);
};
const read = (file: string) => fs.readFileSync(path.join(resources, file), "utf8");

beforeEach(() => {
	dir = fs.mkdtempSync(path.join(os.tmpdir(), "lanna-sync-"));
	built = path.join(dir, "built");
	resources = path.join(dir, "resources");
	put(built, "same.js", "same");
	put(built, "deep/changed.js", "new");
	put(built, "added.js", "added");
	put(resources, "same.js", "same");
	put(resources, "deep/changed.js", "old");
	put(resources, "gone.js", "gone");
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

const changesNow = async () => {
	const { write, remove } = planSync(await treeHashes(built), await treeHashes(resources));
	return [
		...write.sort().map((target) => ({ target, source: path.join(built, target) })),
		...remove.map((target) => ({ target, source: null })),
	];
};

test("a sync writes only what changed, removes what is gone and leaves no work folder", async () => {
	const changes = await changesNow();
	assert.deepEqual(
		changes.map((change) => change.target),
		["added.js", "deep/changed.js", "gone.js"],
	);
	stageSync(changes, resources);
	assert.equal(read("deep/changed.js"), "old", "nothing changes while Lanna still runs");
	applySync(changes, resources).finish();
	assert.deepEqual(await treeHashes(resources), await treeHashes(built));
});

test("a sync that fails partway puts every old file back", async () => {
	const before = await treeHashes(resources);
	const changes = await changesNow();
	stageSync(changes, resources);
	fs.rmSync(path.join(resources, ".lanna-sync", "new", "deep"), { recursive: true });
	assert.throws(() => applySync(changes, resources));
	assert.deepEqual(await treeHashes(resources), before);
});

test("the quick path is used only over a finished copy with the same packaging", () => {
	const exe = path.join(dir, "Lanna.exe");
	const reason = () => fullInstallReason({ root: ROOT, resources, exe });
	assert.match(reason()!, /not installed/);
	fs.writeFileSync(exe, "");
	assert.match(reason()!, /did not come from this command/);
	writeStamp(resources, "another setup");
	assert.match(reason()!, /packaging setup changed/);
	writeStamp(resources, packagingStamp(ROOT));
	assert.equal(reason(), null);
	assert.deepEqual(readStamp(resources), { packaging: packagingStamp(ROOT), deps: null, assets: null });
	writeStamp(resources, { packaging: packagingStamp(ROOT), deps: depsStamp(ROOT), assets: assetsStamp(ROOT) });
	assert.deepEqual(readStamp(resources), {
		packaging: packagingStamp(ROOT),
		deps: depsStamp(ROOT),
		assets: assetsStamp(ROOT),
	});
	fs.mkdirSync(path.join(resources, ".lanna-sync"));
	assert.match(reason()!, /did not finish/);
});
