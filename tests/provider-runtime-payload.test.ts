import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";

const REPO = path.join(import.meta.dirname, "..");
const NODE = process.versions.bun
	? spawnSync("node", ["-p", "process.execPath"], { encoding: "utf8" }).stdout.trim()
	: process.execPath;
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "lanna-packaged-"));
after(() => fs.rmSync(scratch, { recursive: true, force: true }));

function check(server: string) {
	const script = path.join(REPO, "scripts", "smoke-provider-runtime.mjs");
	const { status, stdout, stderr } = spawnSync(NODE, [script, "--standalone", server], { encoding: "utf8" });
	return { status, stdout, stderr };
}

describe("the provider check on a packaged server", () => {
	it("passes with the installed packages, for a key and for a sign-in", () => {
		const { status, stdout, stderr } = check(REPO);
		assert.equal(status, 0, stderr);
		for (const provider of ["google", "opencode", "opencode-go", "github-copilot", "xai", "openai"])
			assert.match(stdout, new RegExp(`^${provider}: ready`, "m"));
	});

	it("fails when the packages are missing, and leaves the folder as it was", () => {
		const empty = path.join(scratch, "empty");
		fs.mkdirSync(empty);
		const { status, stderr } = check(empty);
		assert.equal(status, 1);
		assert.match(stderr, /ERR_MODULE_NOT_FOUND|ENOENT/);
		assert.deepEqual(fs.readdirSync(empty), []);
	});

	it("fails when a module comes from outside the packaged server", () => {
		const borrowing = path.join(scratch, "borrowing");
		fs.mkdirSync(borrowing);
		fs.symlinkSync(path.join(REPO, "node_modules"), path.join(borrowing, "node_modules"), "junction");
		const { status, stderr } = check(borrowing);
		assert.equal(status, 1);
		assert.match(stderr, /not in the packaged server/);
	});
});
