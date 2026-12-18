import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { assertSafeDataDir, explainFailure, freePort, planSandbox } from "./dev-sandbox.ts";

const ROOT = fs.realpathSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."));
const LANGUAGE_FILES = ["language.json", "course.json", "lexicon.json"] as const;
const SNAPSHOT_DIR_NAME = ".seed-snapshot";

export interface SandboxRunOptions {
	seed: boolean;
	seedActivity: boolean;
	copyLanguagesFrom?: string;
	timeoutSeconds: number;
	keepDir: boolean;
	prod: boolean;
	buildFirst: boolean;
	resetDir?: string;
	command: string[];
}

export function parseSandboxRunArgs(args: readonly string[], root: string = ROOT): SandboxRunOptions {
	const divider = args.indexOf("--");
	const flagArgs = divider >= 0 ? args.slice(0, divider) : args;
	const command = divider >= 0 ? [...args.slice(divider + 1)] : [];

	let seed = false;
	let seedActivity = false;
	let copyLanguagesFrom: string | undefined;
	let timeoutSeconds = 90;
	let keepDir = false;
	let prod = false;
	let buildFirst = false;
	let resetDir: string | undefined;

	for (let index = 0; index < flagArgs.length; index += 1) {
		const arg = flagArgs[index]!;
		if (arg === "--seed") {
			seed = true;
		} else if (arg === "--seed-activity") {
			seed = true;
			seedActivity = true;
		} else if (arg === "--keep-dir") {
			keepDir = true;
		} else if (arg === "--prod") {
			prod = true;
		} else if (arg === "--build") {
			prod = true;
			buildFirst = true;
		} else if (arg === "--reset") {
			const next = flagArgs[index + 1];
			if (!next || next.startsWith("--")) throw new Error("--reset requires a sandbox data directory path");
			resetDir = path.resolve(next);
			index += 1;
		} else if (arg === "--timeout") {
			const next = Number(flagArgs[index + 1]);
			if (!Number.isFinite(next) || next <= 0) throw new Error("--timeout requires a positive number of seconds");
			timeoutSeconds = next;
			index += 1;
		} else if (arg === "--copy-languages") {
			const next = flagArgs[index + 1];
			if (next && !next.startsWith("--")) {
				copyLanguagesFrom = path.resolve(next);
				index += 1;
			} else {
				copyLanguagesFrom = path.join(root, "data", "languages");
			}
		} else {
			throw new Error(`Unknown flag: ${arg}`);
		}
	}

	return { seed, seedActivity, copyLanguagesFrom, timeoutSeconds, keepDir, prod, buildFirst, resetDir, command };
}

export function snapshotSandboxProfiles(sandboxDir: string, root: string = ROOT): void {
	assertSafeDataDir(sandboxDir, root);
	const snapshotProfiles = path.join(sandboxDir, SNAPSHOT_DIR_NAME, "profiles");
	fs.rmSync(snapshotProfiles, { recursive: true, force: true });
	const liveProfiles = path.join(sandboxDir, "profiles");
	if (fs.existsSync(liveProfiles)) {
		fs.cpSync(liveProfiles, snapshotProfiles, { recursive: true });
	} else {
		fs.mkdirSync(snapshotProfiles, { recursive: true });
	}
}

export function resetSandboxProfiles(sandboxDir: string, root: string = ROOT): void {
	assertSafeDataDir(sandboxDir, root);
	const snapshotProfiles = path.join(sandboxDir, SNAPSHOT_DIR_NAME, "profiles");
	if (!fs.existsSync(snapshotProfiles)) {
		throw new Error(`No seed snapshot found in ${sandboxDir}`);
	}
	const liveProfiles = path.join(sandboxDir, "profiles");
	fs.rmSync(liveProfiles, { recursive: true, force: true });
	fs.cpSync(snapshotProfiles, liveProfiles, { recursive: true });
}

export function copyLanguageAssets(sourceDir: string, sandboxDir: string, root: string = ROOT): string[] {
	const candidateSource = fs.existsSync(path.join(sourceDir, "languages"))
		? path.join(sourceDir, "languages")
		: sourceDir;
	const fixtureFallback = path.join(root, "scripts", "fixtures", "languages");
	const sourceLanguagesDir = fs.existsSync(candidateSource)
		? candidateSource
		: fs.existsSync(fixtureFallback)
			? fixtureFallback
			: "";
	if (!sourceLanguagesDir) return [];
	const copied: string[] = [];
	const targetLanguagesDir = path.join(sandboxDir, "languages");
	for (const entry of fs.readdirSync(sourceLanguagesDir, { withFileTypes: true })) {
		if (!entry.isDirectory()) continue;
		const srcFolder = path.join(sourceLanguagesDir, entry.name);
		const dstFolder = path.join(targetLanguagesDir, entry.name);
		let copiedAny = false;
		for (const fileName of LANGUAGE_FILES) {
			const srcFile = path.join(srcFolder, fileName);
			const fallbackCourse = fileName === "course.json" ? path.join(root, "curriculum", entry.name, "course.json") : "";
			const chosenFile = fs.existsSync(srcFile)
				? srcFile
				: fallbackCourse && fs.existsSync(fallbackCourse)
					? fallbackCourse
					: "";
			if (!chosenFile) continue;
			fs.mkdirSync(dstFolder, { recursive: true });
			fs.copyFileSync(chosenFile, path.join(dstFolder, fileName));
			copiedAny = true;
		}
		if (copiedAny) copied.push(entry.name);
	}
	return copied.sort();
}

export function seedAddedLanguageProfiles(sandboxDir: string, languages: readonly string[], root: string = ROOT): void {
	assertSafeDataDir(sandboxDir, root);
	for (const language of languages) {
		const profileDir = path.join(sandboxDir, "profiles", language);
		const progressFile = path.join(profileDir, "progress.json");
		if (fs.existsSync(progressFile)) continue;
		fs.mkdirSync(profileDir, { recursive: true });
		fs.writeFileSync(
			progressFile,
			JSON.stringify(
				{
					xp: 120,
					streak: 2,
					days: {},
					goal: { level: "A2", minutesPerDay: 20, daysPerWeek: 5, onboarded: true },
				},
				null,
				"\t",
			),
			"utf-8",
		);
	}
}

export function substituteCommandArgs(command: readonly string[], url: string, dataDir: string): string[] {
	return command.map((token) => token.replaceAll("{URL}", url).replaceAll("{DATA_DIR}", dataDir));
}

function killProcessTree(pid: number | undefined): void {
	if (!pid) return;
	if (process.platform === "win32") {
		spawnSync("taskkill", ["/PID", String(pid), "/T", "/F"], { stdio: "ignore" });
	} else {
		try {
			process.kill(pid, "SIGTERM");
		} catch {
			// Process may have already exited before teardown.
		}
	}
}

async function waitForServerReady(
	url: string,
	timeoutMs: number,
	hasExited: () => { exited: boolean; output: string },
): Promise<void> {
	const startedAt = Date.now();
	const deadline = startedAt + timeoutMs;
	while (Date.now() < deadline) {
		const status = hasExited();
		if (status.exited) {
			const lockNote = explainFailure(status.output);
			throw new Error(lockNote ?? `Sandbox server exited before becoming ready:\n${status.output.slice(-1000)}`);
		}
		try {
			const response = await fetch(url, { signal: AbortSignal.timeout(3000) });
			if (response.status < 500) return;
		} catch {
			// Server still booting; retry until deadline.
		}
		const pollMs = Date.now() - startedAt < 1000 ? 50 : 150;
		await new Promise((resolve) => setTimeout(resolve, pollMs));
	}
	throw new Error(`Sandbox server at ${url} did not become ready within ${Math.round(timeoutMs / 1000)}s`);
}

function runSeedScript(scriptName: string, loaderArgs: readonly string[], env: NodeJS.ProcessEnv): Promise<number> {
	return new Promise((resolve) => {
		const child = spawn(process.execPath, [...loaderArgs, path.join(ROOT, "scripts", scriptName)], {
			cwd: ROOT,
			env,
			stdio: "inherit",
		});
		child.on("close", (code) => resolve(code ?? 1));
		child.on("error", () => resolve(1));
	});
}

async function main(): Promise<void> {
	const rawArgs = process.argv.slice(2);
	if (rawArgs.includes("-h") || rawArgs.includes("--help") || rawArgs.length === 0) {
		console.log(
			"Usage: bun scripts/sandbox-run.ts [--seed] [--seed-activity] [--copy-languages [dir]] [--timeout 90] [--keep-dir] -- <command...>\n" +
				"  Replaces {URL} and {DATA_DIR} in <command>, and sets LANNA_SANDBOX_URL / LANNA_SANDBOX_DATA_DIR.",
		);
		process.exit(rawArgs.length === 0 ? 1 : 0);
	}

	const options = parseSandboxRunArgs(rawArgs);
	if (options.resetDir) {
		resetSandboxProfiles(options.resetDir);
		console.log(`Reset sandbox profiles in ${options.resetDir}`);
		return;
	}
	if (options.command.length === 0) {
		console.error("Missing command after `--`");
		process.exit(1);
	}

	const plan = planSandbox({ port: await freePort() });
	const url = `http://127.0.0.1:${plan.port}`;
	let serverPid: number | undefined;

	try {
		let copiedLanguages: string[] = [];
		if (options.copyLanguagesFrom) {
			copiedLanguages = copyLanguageAssets(options.copyLanguagesFrom, plan.dir);
			if (copiedLanguages.length > 0) console.log(`Copied read-only language data: ${copiedLanguages.join(", ")}`);
		}

		if (options.seed) {
			const loaderArgs = process.versions.bun ? [] : ["--import", "tsx"];
			const seedEnv = plan.env as NodeJS.ProcessEnv;
			const demoStatus = await runSeedScript("demo-measured-minutes.ts", loaderArgs, seedEnv);
			if (demoStatus !== 0) process.exit(demoStatus);
			const parallelStatuses = await Promise.all([
				runSeedScript("seed-stories.ts", loaderArgs, seedEnv),
				runSeedScript("seed-watch.ts", loaderArgs, seedEnv),
			]);
			const failedStatus = parallelStatuses.find((status) => status !== 0);
			if (failedStatus !== undefined) process.exit(failedStatus);
			if (options.seedActivity) {
				const activityStatus = await runSeedScript("seed-activity.ts", loaderArgs, seedEnv);
				if (activityStatus !== 0) process.exit(activityStatus);
			}
			if (copiedLanguages.length > 0) {
				seedAddedLanguageProfiles(plan.dir, copiedLanguages);
			}
		}
		snapshotSandboxProfiles(plan.dir);

		const nextBin = createRequire(import.meta.url).resolve("next/dist/bin/next");
		const nodeRuntime = process.versions.bun ? "node" : process.execPath;
		if (options.buildFirst) {
			const buildResult = spawnSync(nodeRuntime, [nextBin, "build"], {
				cwd: ROOT,
				env: plan.env as NodeJS.ProcessEnv,
				stdio: "inherit",
			});
			if (buildResult.status !== 0) process.exit(buildResult.status ?? 1);
		}
		const nextSubcommand = options.prod ? "start" : "dev";
		let exited = false;
		let outputTail = "";

		const server = spawn(nodeRuntime, [nextBin, nextSubcommand, "-H", "127.0.0.1", "-p", String(plan.port)], {
			cwd: ROOT,
			env: plan.env as NodeJS.ProcessEnv,
			stdio: ["ignore", "pipe", "pipe"],
		});
		serverPid = server.pid;
		for (const stream of [server.stdout, server.stderr]) {
			stream.on("data", (chunk: Buffer) => {
				outputTail = (outputTail + chunk.toString()).slice(-4000);
			});
		}
		server.on("exit", () => {
			exited = true;
		});

		await waitForServerReady(url, options.timeoutSeconds * 1000, () => ({ exited, output: outputTail }));

		const [executable, ...commandArgs] = substituteCommandArgs(options.command, url, plan.dir);
		const commandResult = spawnSync(executable!, commandArgs, {
			cwd: ROOT,
			env: {
				...process.env,
				LANNA_SANDBOX_URL: url,
				LANNA_SANDBOX_DATA_DIR: plan.dir,
				LANNA_SANDBOX_RESET_CMD: `bun scripts/sandbox-run.ts --reset "${plan.dir}"`,
			},
			stdio: "inherit",
			shell: process.platform === "win32",
		});
		process.exitCode = commandResult.status ?? 1;
	} finally {
		killProcessTree(serverPid);
		if (!options.keepDir) {
			fs.rmSync(plan.dir, { recursive: true, force: true });
		}
	}
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
	main().catch((error: unknown) => {
		console.error(error instanceof Error ? error.message : error);
		process.exit(1);
	});
}
