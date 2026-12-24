#!/usr/bin/env bun
// Build Lanna from this checkout and put it over the copy installed on this PC.
//   bun run desktop:install                 fast A/B slot deploy when deps & shell match
//   bun run desktop:install -- --standalone rebuild the full standalone server tree
//   bun run desktop:install -- --full       go through the Windows installer
//   bun run desktop:install -- --skip-build install the installer already in dist/
//   bun run desktop:install -- --no-launch  do not start Lanna afterwards
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createPackage, extractAll } from "@electron/asar";
import {
	applySync,
	assetsStamp,
	clearSlots,
	depsStamp,
	discardStaged,
	fullInstallReason,
	packagingStamp,
	pickNextSlot,
	planSync,
	readStamp,
	stageSync,
	syncNextSlot,
	treeHashes,
	writeStamp,
} from "./lib/desktop-sync.mjs";

const require = createRequire(import.meta.url);
const { readSlotStatus, resolveServerSelection, slotDir, writeActiveSlot } = require("../electron/server-slot.cjs");

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = new Set(process.argv.slice(2));
const INSTALL_DIR = process.env.LANNA_INSTALL_DIR ?? path.join(process.env.LOCALAPPDATA ?? "", "Programs", "lanna");
const INSTALLED_EXE = path.join(INSTALL_DIR, "Lanna.exe");
const RESOURCES = path.join(INSTALL_DIR, "resources");
const STANDALONE = path.join(ROOT, ".next", "standalone");
const SERVER = "server/standalone";
const started = performance.now();

function fail(message) {
	console.error(`✗ ${message}`);
	process.exit(1);
}

const seconds = (from) => `${((performance.now() - from) / 1000).toFixed(1)} s`;

function step(label, command, commandArgs, env = {}) {
	const from = performance.now();
	return new Promise((resolve, reject) => {
		const child = spawn(command, commandArgs, {
			cwd: ROOT,
			env: { ...process.env, ...env },
			stdio: ["ignore", "pipe", "pipe"],
		});
		let output = "";
		child.stdout.on("data", (chunk) => (output += chunk));
		child.stderr.on("data", (chunk) => (output += chunk));
		child.on("error", reject);
		child.on("exit", (code) => {
			if (code !== 0) return reject(new Error(`${label} failed (exit ${code})\n${output}`));
			console.log(`✓ ${label} (${seconds(from)})`);
			resolve();
		});
	});
}

function discardInBackground(directory) {
	if (!fs.existsSync(directory)) return;
	const discarded = path.join(ROOT, "node_modules", ".cache", "lanna-discarded");
	fs.mkdirSync(discarded, { recursive: true });
	fs.renameSync(directory, path.join(discarded, String(Date.now())));
	fs.promises.rm(discarded, { recursive: true, force: true, maxRetries: 5 }).catch(() => {});
}

async function buildNextApp({ skipStandalone = false } = {}) {
	const hasGeneratedTypes = fs.existsSync(path.join(ROOT, ".next", "types"));
	const env = {
		LANNA_TYPES_CHECKED_SEPARATELY: "1",
		NEXT_TELEMETRY_DISABLED: "1",
		...(skipStandalone ? { LANNA_SKIP_STANDALONE: "1" } : {}),
	};
	const buildNext = step("App", process.execPath, ["--bun", "node_modules/next/dist/bin/next", "build"], env);
	if (hasGeneratedTypes) {
		await Promise.all([buildNext, step("Types", process.execPath, ["scripts/typecheck.mjs"])]);
		return true;
	}
	await buildNext;
	return false;
}

async function buildServer() {
	fs.rmSync(path.join(ROOT, "dist"), { recursive: true, force: true });
	discardInBackground(STANDALONE);
	const checkedTypes = await buildNextApp({ skipStandalone: false });
	if (checkedTypes) {
		await step("Server files", process.execPath, ["scripts/build-server.mjs"]);
	} else {
		await Promise.all([
			step("Types", process.execPath, ["scripts/typecheck.mjs"]),
			step("Server files", process.execPath, ["scripts/build-server.mjs"]),
		]);
	}
}

const smoke = (extraArgs = []) =>
	step("Server starts and answers", process.execPath, ["scripts/smoke-server.mjs", "--electron", ...extraArgs]);

function isPidAlive(pid) {
	if (!Number.isInteger(pid) || pid <= 0) return false;
	try {
		process.kill(pid, 0);
		return true;
	} catch {
		return false;
	}
}

function lannaIsRunning() {
	const result = spawnSync("tasklist", ["/FI", "IMAGENAME eq Lanna.exe", "/NH"], { encoding: "utf8" });
	return result.stdout.includes("Lanna.exe");
}

async function closeLanna() {
	if (process.env.LANNA_INSTALL_DIR || !lannaIsRunning()) return;
	console.log("▶ Closing Lanna");
	spawnSync("taskkill", ["/IM", "Lanna.exe", "/T"], { stdio: "ignore" });
	const deadline = Date.now() + 10_000;
	while (lannaIsRunning() && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 100));
	if (lannaIsRunning()) spawnSync("taskkill", ["/IM", "Lanna.exe", "/T", "/F"], { stdio: "ignore" });
}

async function changedShell() {
	const asarPath = path.join(RESOURCES, "app.asar");
	if (!fs.existsSync(asarPath)) return null;
	const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "lanna-shell-"));
	const unpacked = path.join(scratch, "app");
	extractAll(asarPath, unpacked);
	const built = path.join(ROOT, "electron");
	const { write, remove } = planSync(await treeHashes(built), await treeHashes(path.join(unpacked, "electron")));
	if (write.length + remove.length === 0) {
		fs.rmSync(scratch, { recursive: true, force: true });
		return null;
	}
	fs.rmSync(path.join(unpacked, "electron"), { recursive: true });
	fs.cpSync(built, path.join(unpacked, "electron"), { recursive: true });
	const archive = path.join(scratch, "app.asar");
	await createPackage(unpacked, archive);
	return { archive, scratch };
}

async function quickInstall(shell) {
	const [built, installed] = await Promise.all([treeHashes(STANDALONE), treeHashes(path.join(RESOURCES, SERVER))]);
	const { write, remove } = planSync(built, installed);
	const changes = [
		...write.map((file) => ({ target: `${SERVER}/${file}`, source: path.join(STANDALONE, file) })),
		...remove.map((file) => ({ target: `${SERVER}/${file}`, source: null })),
		...(shell ? [{ target: "app.asar", source: shell.archive }] : []),
	];
	const stageStart = performance.now();
	stageSync(changes, RESOURCES);
	const stageMs = performance.now() - stageStart;
	if (shell) fs.rmSync(shell.scratch, { recursive: true, force: true });
	return async () => {
		await closeLanna();
		const applyStart = performance.now();
		applySync(changes, RESOURCES).finish();
		const swapSec = ((stageMs + (performance.now() - applyStart)) / 1000).toFixed(1);
		console.log(`✓ Swapped ${write.length} changed and ${remove.length} removed files (${swapSec} s)`);
	};
}

function readBuildId() {
	try {
		return fs.readFileSync(path.join(ROOT, ".next", "BUILD_ID"), "utf8").trim();
	} catch {
		return null;
	}
}

function readVersion() {
	try {
		return JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8")).version ?? null;
	} catch {
		return null;
	}
}

async function waitForSlotStatus(expectedGeneration, timeoutMs = 20_000) {
	const deadline = Date.now() + timeoutMs;
	while (Date.now() < deadline) {
		const status = readSlotStatus(RESOURCES);
		if (status && Number.isInteger(status.generation) && status.generation >= expectedGeneration) {
			return status;
		}
		await new Promise((resolve) => setTimeout(resolve, 25));
	}
	throw new Error(`Timed out waiting for Lanna to reload slot generation ${expectedGeneration}.`);
}

function resetActiveSlotToStandalone() {
	const current = resolveServerSelection(RESOURCES);
	const status = readSlotStatus(RESOURCES);
	const nextGeneration = Math.max(current.generation, status?.generation ?? 0) + 1;
	writeActiveSlot(RESOURCES, {
		slot: "standalone",
		generation: nextGeneration,
		buildId: readBuildId(),
		version: readVersion(),
		previousSlot: "standalone",
		deployedAt: new Date().toISOString(),
	});
}

async function fastSlotDeploy(stamp, currentAssets) {
	const checkedTypes = await buildNextApp({ skipStandalone: true });
	if (!checkedTypes) await step("Types", process.execPath, ["scripts/typecheck.mjs"]);

	const currentSelection = resolveServerSelection(RESOURCES);
	const nextSlot = pickNextSlot(currentSelection.slot);
	const destSlotDir = slotDir(RESOURCES, nextSlot);
	const syncStart = performance.now();
	const stats = await syncNextSlot({
		repoRoot: ROOT,
		srcNextDir: path.join(ROOT, ".next"),
		standaloneDir: path.join(RESOURCES, SERVER),
		destSlotDir,
		prevSlotDir: currentSelection.dir,
		assetsChanged: stamp.assets !== currentAssets,
	});
	console.log(
		`✓ Synced slot ${nextSlot} (${stats.copied} changed, ${stats.linkedFromPrev} linked, ${stats.pruned} removed; ${seconds(syncStart)})`,
	);

	const status = readSlotStatus(RESOURCES);
	const nextGeneration = Math.max(currentSelection.generation, status?.generation ?? 0) + 1;
	const liveReload = isPidAlive(status?.appPid);

	if (liveReload) {
		const reloadStart = performance.now();
		writeActiveSlot(RESOURCES, {
			slot: nextSlot,
			generation: nextGeneration,
			buildId: readBuildId(),
			version: readVersion(),
			previousSlot: currentSelection.slot,
			deployedAt: new Date().toISOString(),
		});
		const nextStatus = await waitForSlotStatus(nextGeneration);
		if (!nextStatus.ok) {
			throw new Error(
				`Slot ${nextSlot} failed to start (rolled back to ${nextStatus.rolledBackTo}): ${nextStatus.error ?? "unknown error"}`,
			);
		}
		console.log(`✓ Reloaded live server slot ${nextSlot} (${seconds(reloadStart)})`);
		return { reloadedLive: true };
	}

	await smoke(["--standalone", destSlotDir, "--skip-provider"]);
	writeActiveSlot(RESOURCES, {
		slot: nextSlot,
		generation: nextGeneration,
		buildId: readBuildId(),
		version: readVersion(),
		previousSlot: currentSelection.slot,
		deployedAt: new Date().toISOString(),
	});
	return { reloadedLive: false };
}

function builtInstaller() {
	const feed = path.join(ROOT, "dist", "latest.yml");
	if (!fs.existsSync(feed)) fail("dist/latest.yml is missing. Run without --skip-build.");
	const text = fs.readFileSync(feed, "utf8");
	const version = /^version:\s*(\S+)/m.exec(text)?.[1];
	const file = /^path:\s*(\S+)/m.exec(text)?.[1];
	const installer = file && path.join(ROOT, "dist", file);
	if (!version || !installer || !fs.existsSync(installer))
		fail("dist/latest.yml does not point at an installer in dist/.");
	return { version, installer };
}

function installedVersion() {
	const result = spawnSync(
		"powershell",
		["-NoProfile", "-Command", `(Get-Item -LiteralPath '${INSTALLED_EXE}').VersionInfo.ProductVersion`],
		{ encoding: "utf8" },
	);
	return result.stdout.trim();
}

async function runInstaller() {
	const { version, installer } = builtInstaller();
	await closeLanna();
	console.log(`▶ Installing ${path.basename(installer)}`);
	const from = performance.now();
	// /S is the NSIS silent switch; electron-builder's per-user installer replaces the existing copy in place.
	const install = spawnSync(installer, ["/S"], { stdio: "inherit" });
	if (install.status !== 0) fail(`The installer exited with ${install.status}`);
	const now = installedVersion();
	// Windows file versions have four parts: 0.1.2 is stamped as 0.1.2.0.
	if (now !== version && now !== `${version}.0`) fail(`Expected ${version} at ${INSTALLED_EXE}, found "${now}".`);
	console.log(`✓ Installed (${seconds(from)})`);
}

async function main() {
	if (process.platform !== "win32") fail("desktop:install installs the Windows app; run it on Windows.");
	let reloadedLive = false;
	if (args.has("--skip-build")) {
		await runInstaller();
	} else {
		const fullReason = args.has("--full")
			? "--full was given"
			: fullInstallReason({ root: ROOT, resources: RESOURCES, exe: INSTALLED_EXE });
		const stamps = {
			packaging: packagingStamp(ROOT),
			deps: depsStamp(ROOT),
			assets: assetsStamp(ROOT),
		};
		if (fullReason) {
			console.log(`▶ Using the full installer: ${fullReason}`);
			await buildServer();
			await smoke();
			await step("Installer", "node", ["node_modules/electron-builder/cli.js", "--win", "--x64", "--publish", "never"]);
			await runInstaller();
			clearSlots(RESOURCES);
			resetActiveSlotToStandalone();
			writeStamp(RESOURCES, stamps);
		} else {
			const installedStamp = readStamp(RESOURCES);
			const shell = await changedShell();
			const standaloneReason = args.has("--standalone")
				? "--standalone was given"
				: !fs.existsSync(path.join(RESOURCES, SERVER, "server.js"))
					? "installed standalone server is missing"
					: shell
						? "Electron shell files changed"
						: !installedStamp?.deps || installedStamp.deps !== stamps.deps
							? "dependencies, config or curriculum changed"
							: null;

			if (standaloneReason) {
				console.log(`▶ Updating standalone server: ${standaloneReason}`);
				await buildServer();
				const [swap, answers] = await Promise.allSettled([quickInstall(shell), smoke()]);
				if (swap.status === "rejected" || answers.status === "rejected") {
					if (shell) fs.rmSync(shell.scratch, { recursive: true, force: true });
					discardStaged(RESOURCES);
					throw swap.reason ?? answers.reason;
				}
				await swap.value();
				clearSlots(RESOURCES);
				resetActiveSlotToStandalone();
				writeStamp(RESOURCES, stamps);
			} else {
				const result = await fastSlotDeploy(installedStamp, stamps.assets);
				reloadedLive = result.reloadedLive;
			}
		}
	}
	console.log(`\n✓ Lanna is installed (${seconds(started)}).`);
	if (!args.has("--no-launch") && !reloadedLive) {
		const { ELECTRON_RUN_AS_NODE: _unusedRunAsNode, ...launchEnv } = process.env;
		spawn(INSTALLED_EXE, [], { detached: true, stdio: "ignore", env: launchEnv }).unref();
	}
}

await main().catch((error) => fail(error.message));
