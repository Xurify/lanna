import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const REPO_ROOT = fs.realpathSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."));
const ESLINT_BIN = path.join(REPO_ROOT, "node_modules", "eslint", "bin", "eslint.js");
const OXLINT_BIN = path.join(REPO_ROOT, "node_modules", "oxlint", "bin", "oxlint");
const DEFAULT_CACHE_LOCATION = path.join(REPO_ROOT, ".next", "cache", "eslintcache");
const ESLINT_TARGETS = ["app", "components", "src/core", "src/agent", "lib", "proxy.ts", "instrumentation.ts"];

export function resolveEslintTargets(root = REPO_ROOT, explicitTargets = []) {
	if (explicitTargets.length > 0) return explicitTargets;
	return ESLINT_TARGETS.filter((entry) => fs.existsSync(path.join(root, entry)));
}

export function parseLintArgs(args) {
	let useCache = true;
	const targets = [];
	for (const arg of args) {
		if (arg === "--no-cache") useCache = false;
		else if (!arg.startsWith("-")) targets.push(arg);
	}
	return { useCache, targets };
}

function runSubprocess(label, command, args, cwd) {
	return new Promise((resolve) => {
		const startedAt = performance.now();
		const child = spawn(command, args, {
			cwd,
			env: process.env,
			stdio: ["ignore", "pipe", "pipe"],
			shell: false,
		});
		const stdoutChunks = [];
		const stderrChunks = [];
		child.stdout.on("data", (chunk) => stdoutChunks.push(chunk));
		child.stderr.on("data", (chunk) => stderrChunks.push(chunk));
		child.on("close", (code) => {
			resolve({
				label,
				code: code ?? 1,
				ms: Math.round(performance.now() - startedAt),
				stdout: Buffer.concat(stdoutChunks).toString("utf8"),
				stderr: Buffer.concat(stderrChunks).toString("utf8"),
			});
		});
		child.on("error", (error) => {
			resolve({
				label,
				code: 1,
				ms: Math.round(performance.now() - startedAt),
				stdout: "",
				stderr: String(error),
			});
		});
	});
}

async function main() {
	const { useCache, targets } = parseLintArgs(process.argv.slice(2));
	const eslintTargets = resolveEslintTargets(REPO_ROOT, targets);
	const oxlintTargets = targets.length > 0 ? targets : ["."];

	if (useCache) {
		fs.mkdirSync(path.dirname(DEFAULT_CACHE_LOCATION), { recursive: true });
	}

	const eslintArgs = [
		ESLINT_BIN,
		...(useCache ? ["--cache", "--cache-location", DEFAULT_CACHE_LOCATION] : []),
		...eslintTargets,
	];

	const [oxlintResult, eslintResult] = await Promise.all([
		runSubprocess("oxlint", process.execPath, [OXLINT_BIN, ...oxlintTargets], REPO_ROOT),
		runSubprocess("eslint", process.execPath, eslintArgs, REPO_ROOT),
	]);

	for (const result of [oxlintResult, eslintResult]) {
		if (result.stdout) process.stdout.write(result.stdout);
		if (result.stderr) process.stderr.write(result.stderr);
	}

	const failed = oxlintResult.code !== 0 || eslintResult.code !== 0;
	process.exit(failed ? 1 : 0);
}

function isDirectExecution() {
	if (!process.argv[1]) return false;
	try {
		return fs.realpathSync(fileURLToPath(import.meta.url)) === fs.realpathSync(path.resolve(process.argv[1]));
	} catch {
		return import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
	}
}

if (isDirectExecution()) {
	main().catch((error) => {
		console.error(error instanceof Error ? error.message : error);
		process.exit(1);
	});
}
