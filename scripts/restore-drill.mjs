#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_REPO = path.resolve(HERE, "..");
const VERIFY_SCRIPT = path.join(HERE, "verify-data.mjs");
const PARTS = ["data", "keys", "sheets"];
const STAMP_PATTERN = /^\d{8}T\d{6}Z$/;

const USAGE = `Restore a backup snapshot into a scratch folder and verify every JSON/JSONL file.

  node scripts/restore-drill.mjs [--snapshot latest|<name>|<path>] [--home <LANNA_HOME>] [--keep-dir <empty folder>] [--boot-check <image>]

Settings come from flags, then the environment, else $LANNA_REPO/.env:
  LANNA_HOME   folder with backups/, data/, keys/, sheets/
  LANNA_REPO   git checkout (default: repo root above this script)

Exit codes: 0 passed, 1 usage or missing snapshot, 2 missing setting,
3 one or more restored JSON/JSONL files failed to parse, 4 container boot check failed.`;

function parseEnvFile(filePath) {
	const values = {};
	if (!fs.existsSync(filePath)) return values;
	for (const rawLine of fs.readFileSync(filePath, "utf8").split(/\r?\n/)) {
		const line = rawLine.trim();
		if (!line || line.startsWith("#")) continue;
		const separator = line.indexOf("=");
		if (separator <= 0) continue;
		const key = line.slice(0, separator).trim();
		let value = line.slice(separator + 1).trim();
		if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
			value = value.slice(1, -1);
		}
		values[key] = value;
	}
	return values;
}

function parseCliArgs(argv) {
	let snapshot = "latest";
	let home = "";
	let keepDir = "";
	let bootCheckImage = "";
	for (let index = 0; index < argv.length; index += 1) {
		const token = argv[index];
		if (token === "-h" || token === "--help") {
			console.log(USAGE);
			process.exit(0);
		} else if (token === "--snapshot") {
			snapshot = argv[++index] ?? "";
		} else if (token === "--home") {
			home = argv[++index] ?? "";
		} else if (token === "--keep-dir") {
			keepDir = argv[++index] ?? "";
		} else if (token === "--boot-check") {
			bootCheckImage = argv[++index] ?? "";
		} else {
			console.error(`restore-drill: unknown argument ${token}`);
			process.exit(1);
		}
	}
	return { snapshot, home, keepDir, bootCheckImage };
}

function resolveSnapshotDir(snapshot, homeDir) {
	if (!snapshot) {
		console.error("restore-drill: --snapshot needs a name or path");
		process.exit(1);
	}
	if (fs.existsSync(snapshot) && fs.statSync(snapshot).isDirectory()) {
		return path.resolve(snapshot);
	}
	if (!homeDir) {
		console.error("restore-drill: set LANNA_HOME (or pass --home <dir> or a snapshot path)");
		process.exit(2);
	}
	const backupsDir = path.join(homeDir, "backups");
	if (snapshot === "latest") {
		if (!fs.existsSync(backupsDir)) {
			console.error(`restore-drill: no backups folder at ${backupsDir}`);
			process.exit(1);
		}
		const candidates = fs
			.readdirSync(backupsDir, { withFileTypes: true })
			.filter((entry) => entry.isDirectory() && STAMP_PATTERN.test(entry.name))
			.map((entry) => entry.name)
			.sort();
		const newest = candidates[candidates.length - 1];
		if (!newest) {
			console.error(`restore-drill: no snapshots found in ${backupsDir}`);
			process.exit(1);
		}
		return path.join(backupsDir, newest);
	}
	const named = path.join(backupsDir, snapshot);
	if (fs.existsSync(named) && fs.statSync(named).isDirectory()) return named;
	console.error(`restore-drill: no snapshot named ${snapshot}`);
	process.exit(1);
}

function isInsideLiveHome(targetDir, homeDir) {
	if (!homeDir) return false;
	const targetReal = fs.realpathSync(targetDir);
	const homeReal = fs.realpathSync(homeDir);
	if (targetReal === homeReal) return true;
	for (const part of PARTS) {
		const partDir = path.join(homeReal, part);
		if (targetReal === partDir || targetReal.startsWith(`${partDir}${path.sep}`)) return true;
	}
	return false;
}

function main() {
	const options = parseCliArgs(process.argv.slice(2));
	const repoDir = path.resolve(process.env.LANNA_REPO || DEFAULT_REPO);
	const envFileValues = parseEnvFile(path.join(repoDir, ".env"));
	const homeDir = options.home || process.env.LANNA_HOME || envFileValues.LANNA_HOME || "";

	const snapshotDir = resolveSnapshotDir(options.snapshot, homeDir);
	const scratchCreated = !options.keepDir;
	const targetDir = options.keepDir
		? path.resolve(options.keepDir)
		: fs.mkdtempSync(path.join(os.tmpdir(), "lanna-restore-drill-"));

	try {
		if (options.keepDir) {
			fs.mkdirSync(targetDir, { recursive: true });
			if (isInsideLiveHome(targetDir, homeDir)) {
				console.error("restore-drill: restore into a scratch folder, not into live data");
				process.exit(1);
			}
			if (fs.readdirSync(targetDir).length > 0) {
				console.error(`restore-drill: ${targetDir} is not empty`);
				process.exit(1);
			}
		}

		const copiedParts = [];
		for (const part of PARTS) {
			const source = path.join(snapshotDir, part);
			if (!fs.existsSync(source)) continue;
			fs.cpSync(source, path.join(targetDir, part), { recursive: true });
			copiedParts.push(part);
		}
		if (copiedParts.length === 0) {
			console.error(`restore-drill: ${snapshotDir} contains none of ${PARTS.join(", ")}`);
			process.exit(1);
		}

		const verified = spawnSync(process.execPath, [VERIFY_SCRIPT, targetDir], { encoding: "utf8" });
		if (verified.status !== 0) {
			console.error(verified.stderr || verified.stdout || "restore-drill: verify-data failed");
			process.exit(2);
		}

		const lines = (verified.stdout || "").trim().split(/\r?\n/).filter(Boolean);
		const problemLines = lines.filter((line) => !line.startsWith("#"));
		const summary = lines.find((line) => line.startsWith("#")) ?? "# 0 JSON files read, 0 with problems";

		console.log(`[restore-drill] snapshot: ${path.basename(snapshotDir)}`);
		console.log(`[restore-drill] restored parts: ${copiedParts.join(", ")}`);
		console.log(`[restore-drill] ${summary.replace(/^#\s*/, "")}`);
		for (const problem of problemLines) {
			console.error(`[restore-drill] damaged: ${problem}`);
		}
		if (problemLines.length > 0) {
			process.exit(3);
		}

		if (options.bootCheckImage) {
			const dockerBin = process.env.LANNA_DOCKER_BIN || "docker";
			const boot = spawnSync(
				dockerBin,
				[
					"run",
					"--rm",
					"--network",
					"none",
					"--read-only",
					"--tmpfs",
					"/tmp:exec,mode=1777",
					"--tmpfs",
					"/app/.next/cache:mode=1777",
					"--cap-drop",
					"ALL",
					"--security-opt",
					"no-new-privileges:true",
					"--user",
					"10001:10001",
					"-v",
					`${path.join(targetDir, "data")}:/data:ro`,
					"--entrypoint",
					"node",
					options.bootCheckImage,
					"/app/boot-check.mjs",
					"--standalone",
					"/app",
				],
				{ encoding: "utf8" },
			);
			if (boot.status !== 0) {
				console.error(boot.stderr || boot.stdout || "restore-drill: container boot check failed");
				process.exit(4);
			}
			console.log(`[restore-drill] container boot check passed (${options.bootCheckImage})`);
		}

		console.log("[restore-drill] passed.");
	} finally {
		if (scratchCreated) {
			fs.rmSync(targetDir, { recursive: true, force: true });
		}
	}
}

main();
