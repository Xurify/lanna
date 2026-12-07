import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const REPO_ROOT = fs.realpathSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."));

interface GateSpec {
	name: string;
	command: string;
	args: string[];
}

interface GateResult {
	name: string;
	code: number;
	ms: number;
	output: string;
}

function resolveNodeExecutable(): string {
	return process.versions.bun ? "node" : process.execPath;
}

function resolveBunExecutable(): string {
	return process.versions.bun ? process.execPath : "bun";
}

function resolveOxfmtExecutable(): { command: string; prefix: string[] } {
	const binPath = path.join(REPO_ROOT, "node_modules", "oxfmt", "bin", "oxfmt");
	return { command: resolveNodeExecutable(), prefix: [binPath] };
}

export function buildStaticGates(): GateSpec[] {
	const nodeBin = resolveNodeExecutable();
	const bunBin = resolveBunExecutable();
	const oxfmt = resolveOxfmtExecutable();
	return [
		{ name: "typecheck", command: nodeBin, args: ["scripts/typecheck.mjs"] },
		{ name: "lint", command: nodeBin, args: ["scripts/lint.mjs"] },
		{ name: "fmt:check", command: oxfmt.command, args: [...oxfmt.prefix, "--check", "."] },
		{ name: "check:paths", command: bunBin, args: ["scripts/check-paths.ts"] },
		{ name: "audit:api", command: bunBin, args: ["scripts/audit-api-routes.ts"] },
		{ name: "audit:content", command: bunBin, args: ["scripts/audit-content.ts"] },
		{ name: "audit:comments", command: bunBin, args: ["scripts/audit-comments-and-docs.ts", "--check"] },
		{ name: "verify:desktop", command: nodeBin, args: ["scripts/verify-desktop.mjs"] },
	];
}

function runGate(spec: GateSpec): Promise<GateResult> {
	return new Promise((resolve) => {
		const startedAt = performance.now();
		const child = spawn(spec.command, spec.args, {
			cwd: REPO_ROOT,
			env: process.env,
			stdio: ["ignore", "pipe", "pipe"],
			shell: false,
		});
		const chunks: Buffer[] = [];
		child.stdout.on("data", (chunk: Buffer) => chunks.push(chunk));
		child.stderr.on("data", (chunk: Buffer) => chunks.push(chunk));
		child.on("close", (code) => {
			resolve({
				name: spec.name,
				code: code ?? 1,
				ms: Math.round(performance.now() - startedAt),
				output: Buffer.concat(chunks).toString("utf8"),
			});
		});
		child.on("error", (error) => {
			resolve({
				name: spec.name,
				code: 1,
				ms: Math.round(performance.now() - startedAt),
				output: String(error),
			});
		});
	});
}

async function main(): Promise<void> {
	const args = new Set(process.argv.slice(2));
	const includeTests = args.has("--with-tests");
	const includeChangedTests = args.has("--changed-tests");
	const startedAt = performance.now();

	const gates = buildStaticGates();
	const results = await Promise.all(gates.map(runGate));

	if (includeTests || includeChangedTests) {
		const testArgs = includeChangedTests ? ["scripts/test.ts", "--changed"] : ["scripts/test.ts"];
		results.push(
			await runGate({
				name: includeChangedTests ? "test:changed" : "test",
				command: resolveBunExecutable(),
				args: testArgs,
			}),
		);
	}

	const wallMs = Math.round(performance.now() - startedAt);
	const failed = results.filter((entry) => entry.code !== 0);

	for (const entry of results) {
		const label = entry.code === 0 ? "PASS" : "FAIL";
		console.log(`${label.padEnd(5)} ${entry.name.padEnd(16)} ${(entry.ms / 1000).toFixed(2)}s`);
	}
	console.log(
		`\nStatic verification wall time: ${(wallMs / 1000).toFixed(2)}s (${results.length - failed.length}/${results.length} passed)`,
	);

	for (const entry of failed) {
		process.stderr.write(`\n--- ${entry.name} failed (${entry.code}) ---\n${entry.output}\n`);
	}
	process.exit(failed.length > 0 ? 1 : 0);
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
	main().catch((error: unknown) => {
		console.error(error instanceof Error ? error.message : error);
		process.exit(1);
	});
}
