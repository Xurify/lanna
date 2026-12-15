import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isStrictSubpath, isWithinDir } from "../src/core/path-safety.ts";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SCAN_ROOTS = ["src", "app", "components", "scripts", "electron", "tests"] as const;
const RUNTIME_ROOTS = new Set(["src", "app", "components", "electron"]);
const CODE_EXTENSION = /\.(?:ts|tsx|mjs|cjs|js)$/;

export interface PathIssue {
	file: string;
	line: number;
	kind: "unsafe-relative" | "hardcoded-tmp";
	message: string;
}

function collectFiles(dir: string, out: string[] = []): string[] {
	if (!fs.existsSync(dir)) return out;
	for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
		if (entry.name === "node_modules" || entry.name === ".next" || entry.name === "dist") continue;
		const fullPath = path.join(dir, entry.name);
		if (entry.isDirectory()) collectFiles(fullPath, out);
		else if (CODE_EXTENSION.test(entry.name)) out.push(fullPath);
	}
	return out;
}

export function scanSourceForPathIssues(source: string, relativeFile: string): PathIssue[] {
	const issues: PathIssue[] = [];
	const lines = source.split(/\r?\n/);
	const topDir = relativeFile.split("/")[0] ?? "";
	const isRuntimeFile = RUNTIME_ROOTS.has(topDir);

	for (let lineIndex = 0; lineIndex < lines.length; lineIndex += 1) {
		const line = lines[lineIndex]!;
		if (line.includes("path.relative(")) {
			const windowText = lines.slice(lineIndex, Math.min(lines.length, lineIndex + 5)).join("\n");
			const checksParentEscape = /\.startsWith\(\s*["'`]\.\./.test(windowText);
			const checksAbsolute = /\.isAbsolute\(/.test(windowText);
			if (checksParentEscape && !checksAbsolute) {
				issues.push({
					file: relativeFile,
					line: lineIndex + 1,
					kind: "unsafe-relative",
					message:
						'path.relative(...) checked with startsWith("..") without path.isAbsolute(...); breaks across Windows drives (use isWithinDir from src/core/path-safety.ts)',
				});
			}
		}

		if (isRuntimeFile && /["'`]\/tmp\//.test(line)) {
			issues.push({
				file: relativeFile,
				line: lineIndex + 1,
				kind: "hardcoded-tmp",
				message: 'hardcoded Unix "/tmp/" path in runtime code; use os.tmpdir()',
			});
		}
	}

	return issues;
}

export function runCrossDriveSelfTest(): void {
	assert.equal(
		isWithinDir(
			"E:\\t3-worktrees\\lanna\\repo",
			"C:\\Users\\Stream\\AppData\\Local\\Temp\\lanna-sandbox-1",
			path.win32,
		),
		false,
	);
	assert.equal(isWithinDir("E:\\t3-worktrees\\lanna\\repo", "E:\\t3-worktrees\\lanna\\repo\\data", path.win32), true);
	assert.equal(isWithinDir("E:\\t3-worktrees\\lanna\\repo", "E:\\t3-worktrees\\lanna\\repo", path.win32), true);
	assert.equal(
		isWithinDir("E:\\t3-worktrees\\lanna\\repo", "E:\\t3-worktrees\\lanna\\repo\\..notes.pdf", path.win32),
		true,
	);
	assert.equal(isWithinDir("E:\\t3-worktrees\\lanna\\repo", "E:\\t3-worktrees\\other\\data", path.win32), false);
	assert.equal(isStrictSubpath("E:\\t3-worktrees\\lanna\\repo", "E:\\t3-worktrees\\lanna\\repo", path.win32), false);
	assert.equal(
		isStrictSubpath("E:\\t3-worktrees\\lanna\\repo", "C:\\Users\\Stream\\AppData\\Local\\Temp\\x", path.win32),
		false,
	);
	assert.equal(isWithinDir("/workspace/lanna", "/tmp/lanna-sandbox", path.posix), false);
	assert.equal(isWithinDir("/workspace/lanna", "/workspace/lanna/..notes.pdf", path.posix), true);
}

export function auditRepoPaths(root: string = ROOT): { filesScanned: number; issues: PathIssue[] } {
	runCrossDriveSelfTest();
	const issues: PathIssue[] = [];
	let filesScanned = 0;

	for (const folder of SCAN_ROOTS) {
		const files = collectFiles(path.join(root, folder));
		for (const file of files) {
			const relativeFile = path.relative(root, file).split(path.sep).join("/");
			if (relativeFile === "scripts/check-paths.ts") continue;
			filesScanned += 1;
			const source = fs.readFileSync(file, "utf-8");
			issues.push(...scanSourceForPathIssues(source, relativeFile));
		}
	}

	return { filesScanned, issues };
}

function main(): void {
	const asJson = process.argv.includes("--json");
	const report = auditRepoPaths();
	if (asJson) {
		console.log(JSON.stringify(report, null, 2));
	} else if (report.issues.length === 0) {
		console.log(`Path safety check passed (${report.filesScanned} files scanned, cross-drive assertions ok).`);
	} else {
		console.error(`${report.issues.length} path safety issue(s):`);
		for (const issue of report.issues) {
			console.error(`  ${issue.file}:${issue.line} [${issue.kind}] ${issue.message}`);
		}
	}
	process.exit(report.issues.length > 0 ? 1 : 0);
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
