import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = fs.realpathSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."));
const TESTS_DIR = path.join(ROOT, "tests");

const ISOLATION_PATTERNS: readonly RegExp[] = [
	/\bLANNA_(?:DATA_DIR|AUTH_FILE|PROFILE|IGNORE_ENV_KEYS|REPO_CHEATSHEETS_DIR)\b/,
	/(?:from\s+|import\(\s*)["'][^"']*(?:\/config(?:\.ts)?|\/src\/store\/|\/app\/api\/)/,
	/\bprocess\.env\s*=|\bprocess\.chdir\s*\(|\bmock\.module\s*\(/,
	/Object\.assign\(\s*(?:globalThis|global)\b/,
	/\b(?:globalThis|global)\.fetch\s*=(?!=)/,
	/\b(?:spawn|spawnSync|execFile|execFileSync|execSync|fork)\s*\(/,
	/\bpdfjs-dist\b|\/agent\/pdf\/document/,
];

const HEAVY_FILE_PATTERN = /lexicon\.json|auditAllContent|app\/api\//;
const SOLO_HEAVY_PATTERN =
	/data-resilience|grading-eval|lesson\.test|workflow-tooling|self-verifying-tooling|exam\.test|placement|secrets-leak|word-estimate/;
const HEAVY_WEIGHT_TIERS: readonly [RegExp, number][] = [
	[/data-resilience|grading-eval/, 2_000_000],
	[/secrets-leak/, 1_500_000],
	[/placement|workflow-tooling|self-verifying-tooling|exam\.test|lesson\.test/, 1_000_000],
	[/word-estimate|curriculum\.test|watch\.test|path-ids|word-bank|provider-runtime-payload/, 600_000],
];
const TARGET_BATCH_SIZE = 18;
const LEXICON_BATCH_SIZE = 5;

export function needsProcessIsolation(source: string): boolean {
	return ISOLATION_PATTERNS.some((pattern) => pattern.test(source));
}

function estimateWeight(relPath: string, source: string): number {
	let weight = source.length;
	if (HEAVY_FILE_PATTERN.test(source)) weight += 200_000;
	for (const [pattern, bonus] of HEAVY_WEIGHT_TIERS) {
		if (pattern.test(relPath)) {
			weight += bonus;
			break;
		}
	}
	return weight;
}

export function planTestJobs(
	files: readonly string[],
	concurrency: number,
	root: string = ROOT,
): { jobs: string[][]; isolatedCount: number; batchCount: number } {
	const isolatedEntries: { file: string; weight: number }[] = [];
	const soloHeavyEntries: { file: string; weight: number }[] = [];
	const lexiconBatchable: { file: string; weight: number }[] = [];
	const fastBatchable: { file: string; weight: number }[] = [];

	for (const file of files) {
		const source = fs.readFileSync(path.join(root, file), "utf-8");
		const weight = estimateWeight(file, source);
		if (needsProcessIsolation(source)) {
			isolatedEntries.push({ file, weight });
		} else if (SOLO_HEAVY_PATTERN.test(file)) {
			soloHeavyEntries.push({ file, weight });
		} else if (HEAVY_FILE_PATTERN.test(source)) {
			lexiconBatchable.push({ file, weight });
		} else {
			fastBatchable.push({ file, weight });
		}
	}

	const packBatches = (entries: { file: string; weight: number }[], targetSize: number) => {
		if (entries.length === 0) return [] as { files: string[]; weight: number }[];
		entries.sort((left, right) => right.weight - left.weight);
		const count = Math.min(concurrency, Math.max(1, Math.ceil(entries.length / targetSize)));
		const buckets: { files: string[]; weight: number }[] = Array.from({ length: count }, () => ({
			files: [],
			weight: 0,
		}));
		for (let index = 0; index < entries.length; index++) {
			const bucket = buckets[index % count]!;
			bucket.files.push(entries[index]!.file);
			bucket.weight += entries[index]!.weight;
		}
		return buckets;
	};

	const lexiconBatches = packBatches(lexiconBatchable, LEXICON_BATCH_SIZE);
	const fastBatches = packBatches(fastBatchable, TARGET_BATCH_SIZE);
	const allBatches = [...lexiconBatches, ...fastBatches];

	const scheduled = [
		...[...isolatedEntries, ...soloHeavyEntries].map((entry) => ({ files: [entry.file], weight: entry.weight })),
		...allBatches,
	].sort((left, right) => right.weight - left.weight);

	return {
		jobs: scheduled.map((entry) => entry.files),
		isolatedCount: isolatedEntries.length,
		batchCount: allBatches.length,
	};
}

export function resolveAffectedTests(changedFiles: readonly string[], root: string = ROOT): string[] {
	const testsDir = path.join(root, "tests");
	if (!fs.existsSync(testsDir)) return [];
	const allTestFiles = fs
		.readdirSync(testsDir)
		.filter((name) => /\.test\.tsx?$/.test(name))
		.sort()
		.map((name) => path.join("tests", name));

	const normalizedChanged = changedFiles.map((file) => file.replace(/\\/g, "/"));
	const matched = new Set<string>();
	const stemTokens = new Set<string>();

	for (const changed of normalizedChanged) {
		if (/^tests\/.*\.test\.tsx?$/.test(changed) && fs.existsSync(path.join(root, changed))) {
			matched.add(path.normalize(changed));
			continue;
		}
		const baseName = path.basename(changed, path.extname(changed));
		if (baseName && baseName !== "index") stemTokens.add(baseName);
		if (changed.startsWith("curriculum/")) stemTokens.add("chapter-stories");
	}

	if (stemTokens.size === 0) return [...matched].sort();

	for (const testRelPath of allTestFiles) {
		if (matched.has(testRelPath)) continue;
		const testBase = path.basename(testRelPath).replace(/\.test\.tsx?$/, "");
		if (stemTokens.has(testBase)) {
			matched.add(testRelPath);
			continue;
		}
		const source = fs.readFileSync(path.join(root, testRelPath), "utf-8");
		for (const stem of stemTokens) {
			if (source.includes(`/${stem}.`) || source.includes(`/${stem}"`) || source.includes(`/${stem}'`)) {
				matched.add(testRelPath);
				break;
			}
		}
	}

	return [...matched].sort();
}

function listChangedFiles(baseRef: string): string[] {
	const diff = spawnSync("git", ["diff", "--name-only", baseRef], { cwd: ROOT, encoding: "utf8" });
	const untracked = spawnSync("git", ["ls-files", "--others", "--exclude-standard"], { cwd: ROOT, encoding: "utf8" });
	const lines = [
		...(diff.status === 0 ? diff.stdout.split(/\r?\n/) : []),
		...(untracked.status === 0 ? untracked.stdout.split(/\r?\n/) : []),
	];
	return [...new Set(lines.map((line) => line.trim()).filter(Boolean))];
}

function resolveRunner(): { cmd: string; supportsBatch: boolean; argsFor: (files: string[]) => string[] } {
	if (process.versions.bun) {
		return {
			cmd: process.execPath,
			supportsBatch: true,
			argsFor: (files) => ["test", "--timeout", "30000", ...files],
		};
	}
	const bunCheck = spawnSync("bun", ["--version"], { encoding: "utf8", stdio: "ignore" });
	if (bunCheck.status === 0) {
		return {
			cmd: "bun",
			supportsBatch: true,
			argsFor: (files) => ["test", "--timeout", "30000", ...files],
		};
	}
	const tsxCli = path.join(ROOT, "node_modules", "tsx", "dist", "cli.mjs");
	return {
		cmd: process.execPath,
		supportsBatch: false,
		argsFor: (files) => [tsxCli, "--test", ...files],
	};
}

function collectTestFiles(filters: string[]): string[] {
	if (filters.length > 0) {
		const matched: string[] = [];
		for (const filter of filters) {
			const candidate = path.isAbsolute(filter) ? filter : path.resolve(ROOT, filter);
			if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
				matched.push(path.relative(ROOT, candidate));
				continue;
			}
			const all = fs
				.readdirSync(TESTS_DIR)
				.filter((name) => /\.test\.tsx?$/.test(name) && name.includes(filter))
				.sort()
				.map((name) => path.join("tests", name));
			matched.push(...all);
		}
		return [...new Set(matched)];
	}
	return fs
		.readdirSync(TESTS_DIR)
		.filter((name) => /\.test\.tsx?$/.test(name))
		.sort()
		.map((name) => path.join("tests", name));
}

const dataFolders = freshFolder(process.env.LANNA_DATA_DIR ?? os.tmpdir(), "lanna-test-run-");
process.on("exit", () => fs.rmSync(dataFolders, { recursive: true, force: true, maxRetries: 3 }));

function freshFolder(parent: string, prefix: string): string {
	fs.mkdirSync(parent, { recursive: true });
	return fs.mkdtempSync(path.join(parent, prefix));
}

function runTestJob(cmd: string, args: string[]): Promise<{ code: number; output: string }> {
	return new Promise((resolve) => {
		const child = spawn(cmd, args, {
			cwd: ROOT,
			env: { ...process.env, NODE_ENV: "test", LANNA_DATA_DIR: freshFolder(dataFolders, "job-") },
			stdio: ["ignore", "pipe", "pipe"],
		});
		const chunks: Buffer[] = [];
		child.stdout.on("data", (chunk: Buffer) => chunks.push(chunk));
		child.stderr.on("data", (chunk: Buffer) => chunks.push(chunk));
		child.on("close", (code) => {
			resolve({ code: code ?? 1, output: Buffer.concat(chunks).toString("utf8") });
		});
		child.on("error", (error) => {
			resolve({ code: 1, output: String(error) });
		});
	});
}

async function main(): Promise<void> {
	const args = process.argv.slice(2).filter((arg) => arg !== "--");
	const changedIndex = args.indexOf("--changed");
	let files: string[];
	if (changedIndex >= 0) {
		const nextArg = args[changedIndex + 1];
		const baseRef = nextArg && !nextArg.startsWith("-") ? nextArg : "origin/main";
		const changed = listChangedFiles(baseRef);
		files = resolveAffectedTests(changed);
		if (files.length === 0) {
			console.log(`No affected test files matched ${changed.length} changed file(s) against ${baseRef}.`);
			return;
		}
		console.log(`Running ${files.length} affected test file(s) for ${changed.length} changed file(s):`);
	} else {
		files = collectTestFiles(args);
	}
	if (files.length === 0) {
		console.error(`No test files matched: ${args.join(" ")}`);
		process.exit(1);
	}

	const runner = resolveRunner();
	const start = performance.now();

	if (files.length === 1) {
		const result = spawnSync(runner.cmd, runner.argsFor(files), {
			cwd: ROOT,
			stdio: "inherit",
			env: { ...process.env, NODE_ENV: "test", LANNA_DATA_DIR: freshFolder(dataFolders, "job-") },
		});
		process.exit(result.status ?? 1);
	}

	const maxWorkers = Number(process.env.LANNA_TEST_JOBS) || Math.min(os.cpus().length, 16);
	const plan = runner.supportsBatch
		? planTestJobs(files, maxWorkers, ROOT)
		: { jobs: files.map((file) => [file]), isolatedCount: files.length, batchCount: 0 };
	const concurrency = Math.max(1, Math.min(plan.jobs.length, maxWorkers));

	let index = 0;
	let passedFiles = 0;
	const failed: { file: string; output: string; ms: number }[] = [];

	async function worker(): Promise<void> {
		while (index < plan.jobs.length) {
			const jobFiles = plan.jobs[index++]!;
			const jobStart = performance.now();
			const result = await runTestJob(runner.cmd, runner.argsFor(jobFiles));
			const ms = Math.round(performance.now() - jobStart);
			if (result.code === 0) {
				passedFiles += jobFiles.length;
				continue;
			}
			if (jobFiles.length === 1) {
				failed.push({ file: jobFiles[0]!, output: result.output, ms });
				process.stderr.write(`\nFAIL ${jobFiles[0]!} (${ms}ms)\n${result.output}\n`);
				continue;
			}
			let batchFailureCount = 0;
			for (const file of jobFiles) {
				const retryStart = performance.now();
				const retry = await runTestJob(runner.cmd, runner.argsFor([file]));
				const retryMs = Math.round(performance.now() - retryStart);
				if (retry.code === 0) {
					passedFiles++;
				} else {
					batchFailureCount++;
					failed.push({ file, output: retry.output, ms: retryMs });
					process.stderr.write(`\nFAIL ${file} (${retryMs}ms)\n${retry.output}\n`);
				}
			}
			if (batchFailureCount === 0) {
				const label = jobFiles.join(", ");
				failed.push({ file: `batch(${label})`, output: result.output, ms });
				process.stderr.write(`\nFAIL batch isolation (${label}) (${ms}ms)\n${result.output}\n`);
			}
		}
	}

	await Promise.all(Array.from({ length: concurrency }, () => worker()));
	const elapsed = ((performance.now() - start) / 1000).toFixed(2);
	console.log(
		`\nTest files: ${passedFiles} passed, ${failed.length} failed, ${files.length} total (${elapsed}s, ${concurrency} workers, ${plan.isolatedCount} isolated, ${plan.batchCount} batches)`,
	);
	if (failed.length > 0) {
		console.error(`Failed files:\n${failed.map((entry) => `  - ${entry.file}`).join("\n")}`);
		process.exit(1);
	}
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
	main().catch((error) => {
		console.error(error);
		process.exit(1);
	});
}
