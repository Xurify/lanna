import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const REPO_ROOT = fs.realpathSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."));

export interface BenchTarget {
	name: string;
	command: string;
	args: string[];
	coldCleanup?: () => void;
	prepareRun?: () => { env?: Record<string, string>; cleanup?: () => void };
}

export interface BenchResult {
	name: string;
	coldMs: number;
	warmRunsMs: number[];
	warmMedianMs: number;
	allRunsMs: number[];
	medianMs: number;
	ok: boolean;
}

export function median(values: readonly number[]): number {
	if (values.length === 0) return 0;
	const sorted = [...values].sort((left, right) => left - right);
	const middle = Math.floor(sorted.length / 2);
	if (sorted.length % 2 === 1) return sorted[middle]!;
	return Math.round((sorted[middle - 1]! + sorted[middle]!) / 2);
}

function removeIfPresent(relativePath: string): void {
	const fullPath = path.join(REPO_ROOT, relativePath);
	if (fs.existsSync(fullPath)) {
		fs.rmSync(fullPath, { recursive: true, force: true });
	}
}

export function defaultTargets(): BenchTarget[] {
	const eslintCachePath = path.join(".next", "cache", "eslintcache");
	const eslintTargets = ["app", "components", "src/core", "src/agent", "lib", "proxy.ts", "instrumentation.ts"].filter(
		(entry) => fs.existsSync(path.join(REPO_ROOT, entry)),
	);
	return [
		{
			name: "typecheck",
			command: "bun",
			args: ["run", "typecheck"],
			coldCleanup: () => removeIfPresent("tsconfig.tsbuildinfo"),
		},
		{
			name: "oxlint",
			command: "bun",
			args: ["x", "oxlint", "."],
		},
		{
			name: "eslint",
			command: "bun",
			args: ["x", "eslint", "--cache", "--cache-location", eslintCachePath, ...eslintTargets],
			coldCleanup: () => {
				removeIfPresent(".eslintcache");
				removeIfPresent(eslintCachePath);
			},
		},
		{
			name: "lint",
			command: "bun",
			args: ["run", "lint"],
			coldCleanup: () => {
				removeIfPresent(".eslintcache");
				removeIfPresent(eslintCachePath);
			},
		},
		{
			name: "fmt:check",
			command: "bun",
			args: ["run", "fmt:check"],
		},
		{
			name: "check:paths",
			command: "bun",
			args: ["run", "check:paths"],
		},
		{
			name: "audit:api",
			command: "bun",
			args: ["scripts/audit-api-routes.ts"],
		},
		{
			name: "audit:content",
			command: "bun",
			args: ["run", "audit:content"],
		},
		{
			name: "verify:desktop",
			command: "bun",
			args: ["run", "verify:desktop"],
		},
		{
			name: "verify:all",
			command: "bun",
			args: ["run", "verify:all"],
			coldCleanup: () => {
				removeIfPresent("tsconfig.tsbuildinfo");
				removeIfPresent(eslintCachePath);
			},
		},
		{
			name: "test",
			command: "bun",
			args: ["run", "test"],
			prepareRun: () => {
				const runDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "lanna-bench-test-"));
				return {
					env: { NODE_ENV: "test", LANNA_DATA_DIR: runDataDir },
					cleanup: () => fs.rmSync(runDataDir, { recursive: true, force: true }),
				};
			},
		},
		{
			name: "build",
			command: "bun",
			args: ["run", "build"],
			coldCleanup: () => removeIfPresent(path.join(".next", "cache")),
		},
		{
			name: "sandbox:verify-ui",
			command: "bun",
			args: [
				"run",
				"sandbox:run",
				"--",
				"--seed",
				"--prod",
				"--",
				"node",
				"scripts/verify-ui.mjs",
				"{URL}",
				"{DATA_DIR}/shots",
				"today=/",
				"--check-icons",
				"--check-layout",
			],
		},
	];
}

export function parseBenchArgs(args: readonly string[]): {
	warmRuns: number;
	only: Set<string> | null;
	asJson: boolean;
	skipCold: boolean;
} {
	let warmRuns = 3;
	let only: Set<string> | null = null;
	let asJson = false;
	let skipCold = false;

	for (let index = 0; index < args.length; index += 1) {
		const arg = args[index]!;
		if (arg === "--runs") {
			const parsed = Number(args[++index]);
			if (!Number.isInteger(parsed) || parsed < 1) throw new Error("--runs requires a positive integer");
			warmRuns = parsed;
		} else if (arg === "--only") {
			const raw = args[++index] ?? "";
			only = new Set(
				raw
					.split(",")
					.map((item) => item.trim())
					.filter(Boolean),
			);
		} else if (arg === "--json") {
			asJson = true;
		} else if (arg === "--skip-cold") {
			skipCold = true;
		} else {
			throw new Error(`Unknown flag: ${arg}`);
		}
	}

	return { warmRuns, only, asJson, skipCold };
}

function runOnce(target: BenchTarget): { ms: number; ok: boolean; stderrTail: string } {
	const prepared = target.prepareRun?.();
	try {
		const startedAt = performance.now();
		const result = spawnSync(target.command, target.args, {
			cwd: REPO_ROOT,
			env: { ...process.env, ...prepared?.env },
			encoding: "utf8",
			maxBuffer: 32 * 1024 * 1024,
			shell: process.platform === "win32",
		});
		const ms = Math.round(performance.now() - startedAt);
		const ok = result.status === 0;
		const combined = `${result.stdout ?? ""}\n${result.stderr ?? ""}`.trim();
		return { ms, ok, stderrTail: combined.slice(-600) };
	} finally {
		prepared?.cleanup?.();
	}
}

export function formatMs(ms: number): string {
	return ms >= 1000 ? `${(ms / 1000).toFixed(2)}s` : `${ms}ms`;
}

export function formatBenchTable(results: readonly BenchResult[]): string {
	const lines = ["| Check | Cold | Warm runs | Warm median | Status |", "| --- | ---: | --- | ---: | --- |"];
	for (const entry of results) {
		const warmList = entry.warmRunsMs.map(formatMs).join(", ");
		lines.push(
			`| \`${entry.name}\` | ${formatMs(entry.coldMs)} | ${warmList} | **${formatMs(entry.warmMedianMs)}** | ${entry.ok ? "pass" : "FAIL"} |`,
		);
	}
	return lines.join("\n");
}

function main(): void {
	const options = parseBenchArgs(process.argv.slice(2));
	const allTargets = defaultTargets();
	const selected = options.only ? allTargets.filter((target) => options.only!.has(target.name)) : allTargets;
	if (selected.length === 0) {
		console.error("No benchmark targets matched.");
		process.exit(1);
	}

	const results: BenchResult[] = [];
	for (const target of selected) {
		if (!options.asJson) process.stderr.write(`Benchmarking ${target.name}...\n`);
		let coldMs = 0;
		let ok = true;

		if (!options.skipCold) {
			target.coldCleanup?.();
			const cold = runOnce(target);
			coldMs = cold.ms;
			ok = ok && cold.ok;
			if (!cold.ok && !options.asJson) {
				process.stderr.write(`  [cold FAIL ${formatMs(cold.ms)}]\n${cold.stderrTail}\n`);
			}
		}

		const warmRunsMs: number[] = [];
		for (let runIndex = 0; runIndex < options.warmRuns; runIndex += 1) {
			const run = runOnce(target);
			warmRunsMs.push(run.ms);
			ok = ok && run.ok;
			if (!run.ok && !options.asJson) {
				process.stderr.write(`  [warm #${runIndex + 1} FAIL ${formatMs(run.ms)}]\n${run.stderrTail}\n`);
			}
		}

		const allRunsMs = options.skipCold ? warmRunsMs : [coldMs, ...warmRunsMs];
		results.push({
			name: target.name,
			coldMs: options.skipCold ? (warmRunsMs[0] ?? 0) : coldMs,
			warmRunsMs,
			warmMedianMs: median(warmRunsMs),
			allRunsMs,
			medianMs: median(allRunsMs),
			ok,
		});
	}

	if (options.asJson) {
		console.log(JSON.stringify(results, null, 2));
	} else {
		console.log(formatBenchTable(results));
	}
	process.exit(results.every((entry) => entry.ok) ? 0 : 1);
}

function isDirectExecution(): boolean {
	if (!process.argv[1]) return false;
	try {
		return fs.realpathSync(fileURLToPath(import.meta.url)) === fs.realpathSync(path.resolve(process.argv[1]));
	} catch {
		return import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
	}
}

if (isDirectExecution()) {
	main();
}
