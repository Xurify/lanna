import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { after, before, describe, it } from "node:test";

const ROOT = path.resolve(import.meta.dirname, "..");
const UPDATE_SCRIPT = path.join(ROOT, "scripts", "server-update.mjs");
const DRILL_SCRIPT = path.join(ROOT, "scripts", "restore-drill.mjs");

const SCRATCH = fs.mkdtempSync(path.join(os.tmpdir(), "lanna-server-update-"));
after(() => fs.rmSync(SCRATCH, { recursive: true, force: true }));

let counter = 0;
const fresh = (name: string) => {
	const dir = path.join(SCRATCH, `${name}-${counter++}`);
	fs.mkdirSync(dir, { recursive: true });
	return dir;
};
const write = (file: string, content: string) => {
	fs.mkdirSync(path.dirname(file), { recursive: true });
	fs.writeFileSync(file, content, "utf8");
};
const read = (file: string) => fs.readFileSync(file, "utf8");

const GIT_ENV = {
	GIT_CONFIG_GLOBAL: process.platform === "win32" ? "NUL" : "/dev/null",
	GIT_CONFIG_NOSYSTEM: "1",
	GIT_AUTHOR_NAME: "tester",
	GIT_AUTHOR_EMAIL: "tester@example.invalid",
	GIT_COMMITTER_NAME: "tester",
	GIT_COMMITTER_EMAIL: "tester@example.invalid",
};

const git = (cwd: string, ...args: string[]) =>
	execFileSync("git", args, { cwd, env: { ...process.env, ...GIT_ENV }, encoding: "utf8" }).trim();

const DOCKER_STUB_JS = `
import fs from "node:fs";
import path from "node:path";

const args = process.argv.slice(2);
const stubDir = process.env.STUB_DIR;
if (stubDir) fs.appendFileSync(path.join(stubDir, "calls.log"), args.join(" ") + "\\n");

const imagesFile = stubDir ? path.join(stubDir, "images") : "";
const labelsFile = stubDir ? path.join(stubDir, "labels") : "";
const runningFile = stubDir ? path.join(stubDir, "running") : "";

const readLines = (file) => (fs.existsSync(file) ? fs.readFileSync(file, "utf8").split(/\\r?\\n/).filter(Boolean) : []);
const writeLines = (file, lines) => fs.writeFileSync(file, lines.join("\\n") + (lines.length ? "\\n" : ""));

if (args[0] === "--version") {
	console.log("Docker version 29.0.0-stub");
	process.exit(0);
}

if (args[0] === "image") {
	if (args[1] === "inspect") {
		const target = args[args.length - 1];
		if (args[2] === "--format") {
			const match = readLines(labelsFile).find((line) => line.startsWith(target + " "));
			if (match) console.log(match.slice(target.length + 1));
			process.exit(0);
		}
		process.exit(readLines(imagesFile).includes(target) ? 0 : 1);
	}
	if (args[1] === "ls") {
		for (const line of readLines(imagesFile)) {
			const parts = line.split(":");
			if (parts[1]) console.log(parts[1]);
		}
		process.exit(0);
	}
	if (args[1] === "rm") {
		const target = args[2];
		writeLines(imagesFile, readLines(imagesFile).filter((line) => line !== target));
		process.exit(0);
	}
}

if (args[0] === "build") {
	if (process.env.STUB_BUILD_FAIL) process.exit(1);
	let tag = "";
	let revision = "";
	for (let i = 1; i < args.length; i += 1) {
		if (args[i] === "-t") tag = args[++i];
		else if (args[i] === "--label") revision = args[++i].replace(/^org\\.opencontainers\\.image\\.revision=/, "");
	}
	writeLines(imagesFile, [tag, ...readLines(imagesFile).filter((line) => line !== tag)]);
	fs.appendFileSync(labelsFile, tag + " " + revision + "\\n");
	process.exit(0);
}

if (args[0] === "run") {
	process.exit(Number(process.env.STUB_RUN_EXIT || 0));
}

if (args[0] === "compose") {
	const joined = args.join(" ");
	if (joined.includes("up -d")) {
		fs.writeFileSync(runningFile, process.env.LANNA_IMAGE || "");
	} else if (joined.includes("ps -q")) {
		if (fs.existsSync(runningFile) && fs.readFileSync(runningFile, "utf8").trim()) console.log("container1");
	} else if (joined.includes("ps --format")) {
		console.log("lanna Up");
	}
	process.exit(0);
}

if (args[0] === "inspect") {
	const running = fs.existsSync(runningFile) ? fs.readFileSync(runningFile, "utf8").trim() : "";
	console.log(running === (process.env.STUB_UNHEALTHY_IMAGE || "none") ? "unhealthy" : "healthy");
	process.exit(0);
}

process.exit(0);
`;

let dockerBin: string;

before(() => {
	const binDir = fresh("stub-bin");
	const scriptPath = path.join(binDir, "docker-stub.mjs");
	write(scriptPath, DOCKER_STUB_JS);
	if (process.platform === "win32") {
		dockerBin = path.join(binDir, "docker-stub.cmd");
		write(dockerBin, `@echo off\r\n"${process.execPath}" "${scriptPath}" %*\r\n`);
	} else {
		dockerBin = path.join(binDir, "docker-stub");
		write(dockerBin, `#!/usr/bin/env sh\nexec "${process.execPath}" "${scriptPath}" "$@"\n`);
		fs.chmodSync(dockerBin, 0o755);
	}
});

const runNode = (script: string, args: string[], env: Record<string, string>) => {
	const result = spawnSync(process.execPath, [script, ...args], {
		env: { ...process.env, ...GIT_ENV, ...env },
		encoding: "utf8",
	});
	return { status: result.status ?? -1, out: `${result.stdout}${result.stderr}` };
};

describe("server-update.mjs", () => {
	const setup = () => {
		const origin = path.join(fresh("origin"), "origin.git");
		fs.mkdirSync(origin);
		git(origin, "init", "-q", "--bare", "--initial-branch=main");
		const seed = fresh("seed");
		git(seed, "init", "-q", "--initial-branch=main");
		write(path.join(seed, "compose.yaml"), "services: {}\n");
		write(path.join(seed, ".dockerignore"), ".git\nnode_modules\n");
		write(path.join(seed, "curriculum/slovak/cheatsheets/animal-hospital.txt"), "# Animal hospital\nv1\n");
		git(seed, "add", "-A");
		git(seed, "commit", "-q", "-m", "first");
		git(seed, "remote", "add", "origin", origin);
		git(seed, "push", "-q", "origin", "main");
		const checkout = path.join(fresh("checkout"), "repo");
		execFileSync("git", ["clone", "-q", origin, checkout], { env: { ...process.env, ...GIT_ENV } });
		const home = fresh("home");
		const stub = fresh("stub");
		write(path.join(stub, "images"), "");
		write(path.join(stub, "labels"), "");
		const env = {
			LANNA_DOCKER_BIN: dockerBin,
			STUB_DIR: stub,
			LANNA_HOME: home,
			LANNA_REPO: checkout,
			LANNA_HEALTH_POLL_SECONDS: "0",
		};
		const commit = (file: string, content: string, message = "change") => {
			write(path.join(seed, file), content);
			git(seed, "add", "-A");
			git(seed, "commit", "-q", "-m", message);
			git(seed, "push", "-q", "origin", "main");
			return git(seed, "rev-parse", "HEAD");
		};
		const calls = () =>
			fs.existsSync(path.join(stub, "calls.log"))
				? read(path.join(stub, "calls.log")).split(/\r?\n/).filter(Boolean)
				: [];
		const running = () => (fs.existsSync(path.join(stub, "running")) ? read(path.join(stub, "running")).trim() : "");
		const images = () => read(path.join(stub, "images")).split(/\r?\n/).filter(Boolean);
		return { origin, seed, checkout, home, stub, env, commit, calls, running, images };
	};

	const builds = (calls: string[]) => calls.filter((line) => line.startsWith("build "));
	const short = (sha: string) => sha.slice(0, 12);

	it("builds the commit, runs boot-check, switches atomically and records state", () => {
		const envSetup = setup();
		const sha = git(envSetup.checkout, "rev-parse", "origin/main");
		const result = runNode(UPDATE_SCRIPT, [], envSetup.env);
		assert.equal(result.status, 0, result.out);
		const tag = `lanna:${short(sha)}`;
		assert.equal(builds(envSetup.calls()).length, 1);
		assert.ok(
			envSetup
				.calls()
				.some(
					(line) =>
						line.startsWith("run ") &&
						line.includes(tag) &&
						line.includes("--network none") &&
						line.includes("boot-check.mjs"),
				),
		);
		assert.equal(envSetup.running(), tag);
		assert.equal(read(path.join(envSetup.home, "state/deployed")).trim(), sha);
		assert.match(read(path.join(envSetup.checkout, ".env")), new RegExp(`^LANNA_IMAGE=${tag}$`, "m"));
		assert.match(read(path.join(envSetup.home, "logs/update.log")), /now running/);

		const statusOut = runNode(UPDATE_SCRIPT, ["status"], envSetup.env);
		assert.equal(statusOut.status, 0, statusOut.out);
		assert.match(statusOut.out, new RegExp(`deployed:\\s+${sha}`));
	});

	it("skips when already deployed and changes nothing on --dry-run", () => {
		const envSetup = setup();
		const dry = runNode(UPDATE_SCRIPT, ["--dry-run"], envSetup.env);
		assert.equal(dry.status, 0, dry.out);
		assert.match(dry.out, /dry run: would build/);
		assert.equal(builds(envSetup.calls()).length, 0);

		assert.equal(runNode(UPDATE_SCRIPT, [], envSetup.env).status, 0);
		assert.equal(runNode(UPDATE_SCRIPT, [], envSetup.env).status, 0);
		assert.equal(builds(envSetup.calls()).length, 1);
	});

	it("leaves running version untouched on build failure, boot-check failure, and unhealthy rollback", () => {
		const envSetup = setup();
		const failedBuild = runNode(UPDATE_SCRIPT, [], { ...envSetup.env, STUB_BUILD_FAIL: "1" });
		assert.equal(failedBuild.status, 4, failedBuild.out);
		assert.equal(envSetup.running(), "");

		const skipped = runNode(UPDATE_SCRIPT, [], envSetup.env);
		assert.equal(skipped.status, 0, skipped.out);
		assert.match(skipped.out, /failed before/);

		assert.equal(runNode(UPDATE_SCRIPT, ["--force"], envSetup.env).status, 0);
		const firstRunning = envSetup.running();

		envSetup.commit("curriculum/slovak/note-boot.txt", "boot-fail");
		const failedBoot = runNode(UPDATE_SCRIPT, [], { ...envSetup.env, STUB_RUN_EXIT: "1" });
		assert.equal(failedBoot.status, 5, failedBoot.out);
		assert.equal(envSetup.running(), firstRunning);

		const unhealthySha = envSetup.commit("curriculum/slovak/note-health.txt", "health-fail");
		const failedHealth = runNode(UPDATE_SCRIPT, [], {
			...envSetup.env,
			STUB_UNHEALTHY_IMAGE: `lanna:${short(unhealthySha)}`,
		});
		assert.equal(failedHealth.status, 6, failedHealth.out);
		assert.equal(envSetup.running(), firstRunning);
	});

	it("rolls back to previous image, keeps newest 3 images, and enforces lock + clean tree", () => {
		const envSetup = setup();
		const first = git(envSetup.checkout, "rev-parse", "origin/main");
		assert.equal(runNode(UPDATE_SCRIPT, [], envSetup.env).status, 0);
		for (let index = 0; index < 4; index += 1) {
			envSetup.commit(`curriculum/slovak/note-${index}.txt`, String(index));
			assert.equal(runNode(UPDATE_SCRIPT, [], envSetup.env).status, 0);
		}
		assert.equal(envSetup.images().length, 3);
		assert.ok(envSetup.images().includes(envSetup.running()));

		const previousImage = read(path.join(envSetup.home, "state/previous-image")).trim();
		const rolled = runNode(UPDATE_SCRIPT, ["rollback"], envSetup.env);
		assert.equal(rolled.status, 0, rolled.out);
		assert.equal(envSetup.running(), previousImage);
		assert.notEqual(read(path.join(envSetup.home, "state/deployed")).trim(), first);

		write(path.join(envSetup.checkout, "compose.yaml"), "dirty\n");
		assert.equal(runNode(UPDATE_SCRIPT, [], envSetup.env).status, 3);
		git(envSetup.checkout, "checkout", "--", "compose.yaml");

		write(path.join(envSetup.home, "state/update.lock"), JSON.stringify({ pid: process.pid, startedAt: "now" }));
		assert.equal(runNode(UPDATE_SCRIPT, [], envSetup.env).status, 75);
		fs.rmSync(path.join(envSetup.home, "state/update.lock"));
	});

	it("pushes server cheatsheet edits to sheets/<date> without touching main and preserves edits on pull", () => {
		const envSetup = setup();
		const today = new Date().toISOString().slice(0, 10);
		write(path.join(envSetup.home, "sheets/slovak/animal-hospital.txt"), "# Animal hospital\nedited on server\n");
		write(path.join(envSetup.home, "sheets/slovak/mine.txt"), "# Mine\nahoj | | hello\n");
		const mainBefore = git(envSetup.origin, "rev-parse", "main");

		const result = runNode(UPDATE_SCRIPT, [], envSetup.env);
		assert.equal(result.status, 0, result.out);
		const branch = `sheets/${today}`;
		assert.equal(
			git(envSetup.origin, "show", `${branch}:curriculum/slovak/cheatsheets/animal-hospital.txt`),
			"# Animal hospital\nedited on server",
		);
		assert.equal(
			git(envSetup.origin, "show", `${branch}:curriculum/slovak/cheatsheets/mine.txt`),
			"# Mine\nahoj | | hello",
		);
		assert.equal(git(envSetup.origin, "rev-parse", "main"), mainBefore);

		envSetup.commit("curriculum/slovak/cheatsheets/animal-hospital.txt", "# Animal hospital\nedited in repo\n");
		envSetup.commit("curriculum/slovak/cheatsheets/shop.txt", "# Shop\n");
		assert.equal(runNode(UPDATE_SCRIPT, [], envSetup.env).status, 0);
		assert.equal(
			read(path.join(envSetup.home, "sheets/slovak/animal-hospital.txt")),
			"# Animal hospital\nedited on server\n",
		);
		assert.equal(read(path.join(envSetup.home, "sheets/slovak/shop.txt")), "# Shop\n");
	});
});

describe("restore-drill.mjs", () => {
	it("restores latest snapshot into a scratch folder, validates every JSON/JSONL file, and cleans up", () => {
		const home = fresh("drill-home");
		const snap = path.join(home, "backups", "20261225T033000Z");
		write(path.join(snap, "data/profiles/slovak/progress.json"), '{"xp":42}\n');
		write(path.join(snap, "data/profiles/slovak/lessons/2026-12-25.jsonl"), '{"ok":true}\n{"ok":true}\n');
		write(path.join(snap, "keys/auth.json"), '{"OPENROUTER_API_KEY":"sk-or-v1-test"}\n');
		write(path.join(snap, "sheets/slovak/mine.txt"), "# Mine\n");

		const result = runNode(DRILL_SCRIPT, ["--home", home], {});
		assert.equal(result.status, 0, result.out);
		assert.match(result.out, /3 JSON files read, 0 with problems/);
		assert.match(result.out, /passed/);
	});

	it("exits 3 when a restored JSON or JSONL file is corrupt", () => {
		const home = fresh("drill-bad");
		const snap = path.join(home, "backups", "20261225T033000Z");
		write(path.join(snap, "data/progress.json"), '{"xp":');
		write(path.join(snap, "keys/auth.json"), "{}\n");

		const result = runNode(DRILL_SCRIPT, ["--home", home], {});
		assert.equal(result.status, 3, result.out);
		assert.match(result.out, /damaged:.*progress\.json/);
	});

	it("refuses restoring into live data or a non-empty folder", () => {
		const home = fresh("drill-guard");
		const snap = path.join(home, "backups", "20261225T033000Z");
		write(path.join(snap, "data/progress.json"), '{"xp":1}\n');
		write(path.join(home, "data/live.json"), '{"live":true}\n');

		const liveAttempt = runNode(DRILL_SCRIPT, ["--home", home, "--keep-dir", path.join(home, "data")], {});
		assert.equal(liveAttempt.status, 1, liveAttempt.out);

		const nonEmpty = fresh("non-empty");
		write(path.join(nonEmpty, "existing.txt"), "keep");
		const nonEmptyAttempt = runNode(DRILL_SCRIPT, ["--home", home, "--keep-dir", nonEmpty], {});
		assert.equal(nonEmptyAttempt.status, 1, nonEmptyAttempt.out);
	});
});
