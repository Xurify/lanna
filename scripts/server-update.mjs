#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_REPO = path.resolve(HERE, "..");

const USAGE = `Bring the server to the newest commit of a branch without taking it down:
build an image, boot-check it, switch to it only when the check passes, and
keep a few earlier images to roll back to.

  node scripts/server-update.mjs [update] [--ref main] [--dry-run] [--force] [--no-sheets]
  node scripts/server-update.mjs rollback [image-tag]
  node scripts/server-update.mjs status

Settings come from the environment, else from KEY=value lines in $LANNA_REPO/.env:
  LANNA_HOME               required: folder with data/, keys/, sheets/
  LANNA_REPO               git checkout (default: repo root above this script)
  LANNA_REMOTE             git remote to follow (default: origin)
  LANNA_IMAGE_NAME         image repository name (default: lanna)
  LANNA_KEEP_IMAGES        built images to keep (default: 3)
  LANNA_DOCKER_BUILD_ARGS  extra docker build arguments

Exit codes: 0 done, 1 usage, 2 missing tool or setting, 3 local changes,
4 build failed, 5 boot check failed, 6 unhealthy (rolled back), 75 locked.`;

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

function readSetting(name, envFileValues, fallback = "") {
	const fromEnv = process.env[name];
	if (fromEnv !== undefined && fromEnv !== "") return fromEnv;
	const fromFile = envFileValues[name];
	if (fromFile !== undefined && fromFile !== "") return fromFile;
	return fallback;
}

function splitArgs(raw) {
	if (!raw.trim()) return [];
	const parts = [];
	let current = "";
	let quote = null;
	for (let index = 0; index < raw.length; index += 1) {
		const ch = raw[index];
		if (quote) {
			if (ch === quote) quote = null;
			else current += ch;
		} else if (ch === '"' || ch === "'") {
			quote = ch;
		} else if (/\s/.test(ch)) {
			if (current) {
				parts.push(current);
				current = "";
			}
		} else {
			current += ch;
		}
	}
	if (current) parts.push(current);
	return parts;
}

function parseCliArgs(argv) {
	let command = "update";
	let ref = "main";
	let dryRun = false;
	let force = false;
	let pushSheets = true;
	let rollbackTo = "";

	for (let index = 0; index < argv.length; index += 1) {
		const token = argv[index];
		if (token === "-h" || token === "--help") {
			console.log(USAGE);
			process.exit(0);
		} else if (token === "update" || token === "rollback" || token === "status") {
			command = token;
		} else if (token === "--ref") {
			const next = argv[++index];
			if (!next) {
				console.error("server-update: --ref needs a branch");
				process.exit(1);
			}
			ref = next;
		} else if (token === "--dry-run") {
			dryRun = true;
		} else if (token === "--force") {
			force = true;
		} else if (token === "--no-sheets") {
			pushSheets = false;
		} else if (token.startsWith("-")) {
			console.error(`server-update: unknown option ${token}`);
			process.exit(1);
		} else if (command === "rollback" && !rollbackTo) {
			rollbackTo = token;
		} else {
			console.error(`server-update: unexpected argument ${token}`);
			process.exit(1);
		}
	}
	return { command, ref, dryRun, force, pushSheets, rollbackTo };
}

function isProcessAlive(pid) {
	if (!Number.isInteger(pid) || pid <= 0) return false;
	try {
		process.kill(pid, 0);
		return true;
	} catch (error) {
		return error && error.code === "EPERM";
	}
}

function acquireLock(lockFile) {
	for (let attempt = 0; attempt < 2; attempt += 1) {
		try {
			const handle = fs.openSync(lockFile, "wx", 0o600);
			fs.writeFileSync(handle, JSON.stringify({ pid: process.pid, startedAt: new Date().toISOString() }));
			fs.closeSync(handle);
			return () => {
				try {
					fs.rmSync(lockFile, { force: true });
				} catch {}
			};
		} catch (error) {
			if (!error || error.code !== "EEXIST") throw error;
			try {
				const holder = JSON.parse(fs.readFileSync(lockFile, "utf8"));
				if (isProcessAlive(holder.pid)) return null;
			} catch {
				return null;
			}
			fs.rmSync(lockFile, { force: true });
		}
	}
	return null;
}

function sha256Buffer(buffer) {
	return createHash("sha256").update(buffer).digest("hex");
}

function sha256File(filePath) {
	return sha256Buffer(fs.readFileSync(filePath));
}

function shortSha(sha) {
	return sha.slice(0, 12);
}

function readTrimmed(filePath) {
	try {
		return fs.readFileSync(filePath, "utf8").trim();
	} catch {
		return "";
	}
}

function sleepMs(ms) {
	if (ms <= 0) return;
	Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function runCommand(bin, args, options = {}) {
	const needsShell = process.platform === "win32" && /\.(?:cmd|bat)$/i.test(bin);
	return spawnSync(bin, args, {
		encoding: "utf8",
		shell: needsShell,
		...options,
	});
}

function commandExists(bin) {
	if (path.isAbsolute(bin) || bin.includes(path.sep) || bin.includes("/")) {
		return fs.existsSync(bin);
	}
	const result = runCommand(bin, ["--version"], { stdio: "ignore" });
	return !result.error;
}

function main() {
	const options = parseCliArgs(process.argv.slice(2));
	const repoDir = path.resolve(process.env.LANNA_REPO || DEFAULT_REPO);
	const envFilePath = path.join(repoDir, ".env");
	const envFileValues = parseEnvFile(envFilePath);

	const homeDir = readSetting("LANNA_HOME", envFileValues);
	const remote = readSetting("LANNA_REMOTE", envFileValues, "origin");
	const imageName = readSetting("LANNA_IMAGE_NAME", envFileValues, "lanna");
	const keepImages = Math.max(1, Number(readSetting("LANNA_KEEP_IMAGES", envFileValues, "3")) || 3);
	const dockerBuildArgs = splitArgs(readSetting("LANNA_DOCKER_BUILD_ARGS", envFileValues, ""));
	const healthPollSeconds = Number(readSetting("LANNA_HEALTH_POLL_SECONDS", envFileValues, "2"));
	const dockerBin = readSetting("LANNA_DOCKER_BIN", envFileValues, "docker");

	if (!homeDir) {
		console.error(`server-update: set LANNA_HOME (in ${envFilePath} or the environment)`);
		process.exit(2);
	}
	if (!fs.existsSync(path.join(repoDir, ".git"))) {
		console.error(`server-update: ${repoDir} is not a git checkout`);
		process.exit(2);
	}
	if (!commandExists("git")) {
		console.error("server-update: git is not installed");
		process.exit(2);
	}
	if (!commandExists(dockerBin)) {
		console.error(`server-update: ${dockerBin} is not installed`);
		process.exit(2);
	}

	const stateDir = path.join(homeDir, "state");
	const logsDir = path.join(homeDir, "logs");
	const sheetsDir = path.join(homeDir, "sheets");
	const logFile = path.join(logsDir, "update.log");
	fs.mkdirSync(stateDir, { recursive: true });
	fs.mkdirSync(logsDir, { recursive: true });
	fs.mkdirSync(sheetsDir, { recursive: true });

	const log = (message) => {
		const line = `${new Date().toISOString().replace(/\.\d{3}Z$/, "Z")} ${message}`;
		console.log(line);
		fs.appendFileSync(logFile, `${line}\n`, "utf8");
	};

	const appendLog = (text) => {
		if (text) fs.appendFileSync(logFile, text.endsWith("\n") ? text : `${text}\n`, "utf8");
	};

	const releaseLock = acquireLock(path.join(stateDir, "update.lock"));
	if (!releaseLock) {
		log("another server-update run is active; leaving it alone");
		process.exit(75);
	}

	const git = (args, cwd = repoDir) => {
		const result = runCommand("git", args, { cwd });
		if (result.status !== 0) {
			throw new Error(`git ${args.join(" ")} failed: ${(result.stderr || result.stdout || "").trim()}`);
		}
		return (result.stdout || "").trim();
	};

	const gitRaw = (args, cwd = repoDir) => {
		return spawnSync("git", args, { cwd });
	};

	const docker = (args, extraEnv = {}) => {
		return runCommand(dockerBin, args, { env: { ...process.env, ...extraEnv } });
	};

	const compose = (args, extraEnv = {}) => {
		return docker(
			["compose", "--project-directory", repoDir, "-f", path.join(repoDir, "compose.yaml"), ...args],
			extraEnv,
		);
	};

	const setImageInEnv = (tag) => {
		const current = fs.existsSync(envFilePath) ? fs.readFileSync(envFilePath, "utf8") : "";
		const lines = current ? current.split(/\r?\n/) : [];
		let replaced = false;
		const updated = lines.map((line) => {
			if (line.startsWith("LANNA_IMAGE=")) {
				replaced = true;
				return `LANNA_IMAGE=${tag}`;
			}
			return line;
		});
		if (!replaced) {
			if (updated.length > 0 && updated[updated.length - 1] === "") updated.pop();
			updated.push(`LANNA_IMAGE=${tag}`);
		}
		fs.writeFileSync(envFilePath, `${updated.join("\n").replace(/\n*$/, "")}\n`, "utf8");
	};

	const imageExists = (tag) => docker(["image", "inspect", tag]).status === 0;

	const waitHealthy = () => {
		const ps = compose(["ps", "-q", "lanna"]);
		const containerId = (ps.stdout || "")
			.split(/\r?\n/)
			.find((line) => line.trim())
			?.trim();
		if (!containerId) return false;
		for (let attempt = 0; attempt < 60; attempt += 1) {
			const inspected = docker(["inspect", "--format", "{{.State.Health.Status}}", containerId]);
			if ((inspected.stdout || "").trim() === "healthy") return true;
			sleepMs(Math.max(0, healthPollSeconds) * 1000);
		}
		return false;
	};

	const switchTo = (tag, sha) => {
		setImageInEnv(tag);
		git(["checkout", "-q", sha]);
		const up = compose(["up", "-d", "--remove-orphans"], { LANNA_IMAGE: tag });
		appendLog(up.stdout);
		appendLog(up.stderr);
		if (up.status !== 0) {
			throw new Error(`docker compose up failed (exit ${up.status})`);
		}
	};

	const recordDeployed = (sha, tag) => {
		const deployedPath = path.join(stateDir, "deployed");
		const deployedImagePath = path.join(stateDir, "deployed-image");
		if (fs.existsSync(deployedPath)) {
			fs.copyFileSync(deployedPath, path.join(stateDir, "previous"));
			if (fs.existsSync(deployedImagePath)) {
				fs.copyFileSync(deployedImagePath, path.join(stateDir, "previous-image"));
			}
		}
		fs.writeFileSync(deployedPath, `${sha}\n`, "utf8");
		fs.writeFileSync(deployedImagePath, `${tag}\n`, "utf8");
		fs.appendFileSync(
			path.join(stateDir, "history"),
			`${new Date().toISOString().replace(/\.\d{3}Z$/, "Z")} ${sha} ${tag}\n`,
			"utf8",
		);
	};

	const pruneImages = () => {
		const current = readTrimmed(path.join(stateDir, "deployed-image"));
		const previous = readTrimmed(path.join(stateDir, "previous-image"));
		const listed = docker(["image", "ls", imageName, "--format", "{{.Tag}}"]);
		const tags = (listed.stdout || "")
			.split(/\r?\n/)
			.map((tag) => tag.trim())
			.filter((tag) => /^[0-9a-f]{12}$/.test(tag));
		let kept = 0;
		for (const tag of tags) {
			kept += 1;
			if (kept <= keepImages) continue;
			const fullTag = `${imageName}:${tag}`;
			if (fullTag === current || fullTag === previous) continue;
			log(`removing old image ${fullTag}`);
			const removed = docker(["image", "rm", fullTag]);
			if (removed.status !== 0) log(`could not remove ${fullTag}`);
		}
	};

	const pushSheetEdits = () => {
		const base = `${remote}/${options.ref}`;
		const pushedListPath = path.join(stateDir, "sheets-pushed");
		const pushedLines = new Set(
			fs.existsSync(pushedListPath) ? fs.readFileSync(pushedListPath, "utf8").split(/\r?\n/).filter(Boolean) : [],
		);
		const pending = [];
		for (const langEntry of fs.readdirSync(sheetsDir, { withFileTypes: true })) {
			if (!langEntry.isDirectory()) continue;
			const langDir = path.join(sheetsDir, langEntry.name);
			for (const fileEntry of fs.readdirSync(langDir, { withFileTypes: true })) {
				if (!fileEntry.isFile() || !fileEntry.name.endsWith(".txt")) continue;
				const fullPath = path.join(langDir, fileEntry.name);
				const rel = `curriculum/${langEntry.name}/cheatsheets/${fileEntry.name}`;
				const localHash = sha256File(fullPath);
				const remoteShow = gitRaw(["show", `${base}:${rel}`]);
				if (remoteShow.status === 0 && sha256Buffer(remoteShow.stdout) === localHash) continue;
				if (pushedLines.has(`${rel} ${localHash}`)) continue;
				pending.push({ fullPath, lang: langEntry.name, name: fileEntry.name, rel, hash: localHash });
			}
		}
		if (pending.length === 0) return;

		const today = new Date().toISOString().slice(0, 10);
		let branch = `sheets/${today}`;
		let suffix = 1;
		while (
			gitRaw(["ls-remote", "--exit-code", "--heads", remote, branch]).status === 0 ||
			gitRaw(["show-ref", "--verify", "--quiet", `refs/heads/${branch}`]).status === 0
		) {
			suffix += 1;
			branch = `sheets/${today}-${suffix}`;
		}
		if (options.dryRun) {
			log(`dry run: would push ${pending.length} edited cheatsheet(s) to ${remote} ${branch}`);
			return;
		}
		const worktreeDir = fs.mkdtempSync(path.join(os.tmpdir(), "lanna-sheets-"));
		try {
			git(["worktree", "add", "-q", "-b", branch, worktreeDir, base]);
			for (const item of pending) {
				const targetDir = path.join(worktreeDir, "curriculum", item.lang, "cheatsheets");
				fs.mkdirSync(targetDir, { recursive: true });
				fs.copyFileSync(item.fullPath, path.join(targetDir, item.name));
			}
			git(["add", "curriculum"], worktreeDir);
			git(
				[
					"-c",
					"user.name=Lanna server",
					"-c",
					"user.email=server@lanna.invalid",
					"commit",
					"-q",
					"-m",
					"Save the cheatsheets edited on the server\n\nThe server writes a cheatsheet edit to its own folder. This branch holds those edits so they can be merged into the repo.",
				],
				worktreeDir,
			);
			const pushed = runCommand("git", ["push", "-q", remote, branch], { cwd: worktreeDir });
			if (pushed.status === 0) {
				for (const item of pending) {
					fs.appendFileSync(pushedListPath, `${item.rel} ${item.hash}\n`, "utf8");
				}
				log(`pushed ${pending.length} edited cheatsheet(s) to ${remote} ${branch}`);
			} else {
				log(`WARNING: could not push ${branch}; the edits stay on the server and are tried again next run`);
			}
		} finally {
			runCommand("git", ["worktree", "remove", "--force", worktreeDir], { cwd: repoDir });
			fs.rmSync(worktreeDir, { recursive: true, force: true });
		}
	};

	const pullSheetsFromRepo = (sha, previousSha) => {
		const listed = git(["ls-tree", "-r", "--name-only", sha, "--", "curriculum"]);
		for (const rel of listed.split(/\r?\n/).filter(Boolean)) {
			const match = /^curriculum\/([^/]+)\/cheatsheets\/([^/]+\.txt)$/.exec(rel);
			if (!match) continue;
			const [, lang, name] = match;
			const langDir = path.join(sheetsDir, lang);
			const targetPath = path.join(langDir, name);
			fs.mkdirSync(langDir, { recursive: true });
			const nextContent = gitRaw(["show", `${sha}:${rel}`]).stdout;
			const nextHash = sha256Buffer(nextContent);
			if (!fs.existsSync(targetPath)) {
				fs.writeFileSync(targetPath, nextContent);
				continue;
			}
			const currentHash = sha256File(targetPath);
			if (currentHash === nextHash) continue;
			let previousHash = "";
			if (previousSha) {
				const prevShow = gitRaw(["show", `${previousSha}:${rel}`]);
				if (prevShow.status === 0) previousHash = sha256Buffer(prevShow.stdout);
			}
			if (currentHash === previousHash) {
				fs.writeFileSync(targetPath, nextContent);
			}
		}
	};

	const runBootCheck = (tag) => {
		const result = docker([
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
			"--entrypoint",
			"node",
			tag,
			"/app/boot-check.mjs",
			"--standalone",
			"/app",
			"--image-checks",
		]);
		appendLog(result.stdout);
		appendLog(result.stderr);
		return result.status === 0;
	};

	const doStatus = () => {
		const deployed = readTrimmed(path.join(stateDir, "deployed")) || "none";
		const deployedImage = readTrimmed(path.join(stateDir, "deployed-image")) || "no image";
		const previous = readTrimmed(path.join(stateDir, "previous")) || "none";
		const previousImage = readTrimmed(path.join(stateDir, "previous-image")) || "no image";
		const images = (docker(["image", "ls", imageName, "--format", "{{.Tag}}"]).stdout || "")
			.split(/\r?\n/)
			.filter(Boolean)
			.join(" ");
		const container =
			(compose(["ps", "--format", "{{.Name}} {{.Status}}"]).stdout || "").split(/\r?\n/).find(Boolean) || "";
		console.log(`deployed:  ${deployed} (${deployedImage})`);
		console.log(`previous:  ${previous} (${previousImage})`);
		console.log(`images:    ${images}`);
		console.log(`container: ${container}`);
		console.log(`log:       ${logFile}`);
	};

	const doRollback = () => {
		let tag = options.rollbackTo || readTrimmed(path.join(stateDir, "previous-image"));
		if (!tag) {
			log("nothing to roll back to");
			return 1;
		}
		if (!tag.includes(":")) tag = `${imageName}:${tag}`;
		if (!imageExists(tag)) {
			log(`image ${tag} is not on this machine`);
			return 1;
		}
		const inspected = docker([
			"image",
			"inspect",
			"--format",
			'{{index .Config.Labels "org.opencontainers.image.revision"}}',
			tag,
		]);
		const sha = (inspected.stdout || "").trim();
		if (!sha) {
			log(`image ${tag} has no revision label`);
			return 1;
		}
		const fromSha = readTrimmed(path.join(stateDir, "deployed"));
		log(`rolling back to ${tag} (${shortSha(sha)})`);
		if (fromSha && fromSha !== sha) {
			fs.writeFileSync(path.join(stateDir, `failed-${fromSha}`), "", "utf8");
		}
		switchTo(tag, sha);
		if (waitHealthy()) {
			recordDeployed(sha, tag);
			log(`rollback done; ${shortSha(fromSha)} will not be deployed again until --force`);
			return 0;
		}
		log(`ERROR: ${tag} did not become healthy after the rollback`);
		return 6;
	};

	const doUpdate = () => {
		const dirty = git(["status", "--porcelain", "--untracked-files=no"]);
		if (dirty) {
			log(`the checkout at ${repoDir} has local changes; commit or discard them first`);
			return 3;
		}
		git(["fetch", "-q", "--prune", remote, options.ref]);
		const targetSha = git(["rev-parse", `${remote}/${options.ref}^{commit}`]);
		const targetShort = shortSha(targetSha);
		const tag = `${imageName}:${targetShort}`;
		const deployedSha = readTrimmed(path.join(stateDir, "deployed"));

		if (options.pushSheets) pushSheetEdits();

		if (targetSha === deployedSha && !options.force && imageExists(tag)) {
			const running = (compose(["ps", "-q", "--status", "running"]).stdout || "").trim();
			if (!running) {
				log(`${targetShort} is deployed but not running; starting it`);
				if (!options.dryRun) compose(["up", "-d", "--remove-orphans"], { LANNA_IMAGE: tag });
			}
			return 0;
		}
		if (fs.existsSync(path.join(stateDir, `failed-${targetSha}`)) && !options.force) {
			log(`WARNING: ${targetShort} failed before; waiting for a newer commit (use --force to try again)`);
			return 0;
		}
		if (options.dryRun) {
			log(
				`dry run: would build ${tag} from ${remote}/${options.ref}, boot-check it and switch to it (now: ${shortSha(deployedSha || "none")})`,
			);
			return 0;
		}

		log(`updating ${deployedSha ? `${shortSha(deployedSha)} ` : ""}to ${targetShort}`);
		if (!imageExists(tag)) {
			const buildContext = fs.mkdtempSync(path.join(os.tmpdir(), "lanna-build-"));
			try {
				git(["worktree", "add", "--detach", "-q", buildContext, targetSha]);
				const built = docker([
					"build",
					...dockerBuildArgs,
					"--label",
					`org.opencontainers.image.revision=${targetSha}`,
					"-t",
					tag,
					buildContext,
				]);
				appendLog(built.stdout);
				appendLog(built.stderr);
				if (built.status !== 0) {
					fs.writeFileSync(path.join(stateDir, `failed-${targetSha}`), "", "utf8");
					log(`ERROR: the build failed; the running version is untouched (details in ${logFile})`);
					return 4;
				}
			} finally {
				runCommand("git", ["worktree", "remove", "--force", buildContext], { cwd: repoDir });
				fs.rmSync(buildContext, { recursive: true, force: true });
			}
		}

		if (!runBootCheck(tag)) {
			fs.writeFileSync(path.join(stateDir, `failed-${targetSha}`), "", "utf8");
			log(`ERROR: the boot check failed for ${tag}; the running version is untouched (details in ${logFile})`);
			return 5;
		}

		const previousTag = readTrimmed(path.join(stateDir, "deployed-image"));
		switchTo(tag, targetSha);
		if (waitHealthy()) {
			recordDeployed(targetSha, tag);
			pullSheetsFromRepo(targetSha, deployedSha);
			pruneImages();
			log(`now running ${tag}`);
			return 0;
		}
		fs.writeFileSync(path.join(stateDir, `failed-${targetSha}`), "", "utf8");
		log(`ERROR: ${tag} did not become healthy`);
		if (previousTag && imageExists(previousTag) && deployedSha) {
			switchTo(previousTag, deployedSha);
			log(`went back to ${previousTag}`);
		}
		return 6;
	};

	let exitCode = 0;
	try {
		if (options.command === "status") doStatus();
		else if (options.command === "rollback") exitCode = doRollback();
		else exitCode = doUpdate();
	} finally {
		releaseLock();
	}
	process.exit(exitCode);
}

main();
