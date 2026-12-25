import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import ts from "typescript";

const ROOT = fs.realpathSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."));
export const CODE_ROOTS = ["app", "components", "src", "lib", "electron"] as const;
const CODE_FILE = /\.(?:ts|tsx|mts|cts|js|jsx|mjs|cjs)$/;
const CONTEXT_FILES = ["AGENTS.md", "CLAUDE.md"] as const;
const RULES_MAX_BYTES = 16 * 1024;

export type CommentKind = "doc" | "block" | "line";

export interface SourceComment {
	kind: CommentKind;
	start: number;
	end: number;
	line: number;
	text: string;
}

const TOOL_DIRECTIVE =
	/@ts-(?:expect-error|ignore|nocheck|check)|eslint-|oxlint-|(?:istanbul|v8|c8) ignore|webpack[A-Z]|[@#]__(?:PURE|NO_SIDE_EFFECTS)__|@(?:jsx|jsxImportSource|jsxFrag|license|preserve|vitest-environment|jest-environment)\b/;

export function isToolDirective(commentText: string): boolean {
	return TOOL_DIRECTIVE.test(commentText);
}

function scriptKindFor(file: string): ts.ScriptKind {
	if (/\.[mc]?tsx$|\.tsx$/.test(file)) return ts.ScriptKind.TSX;
	if (/\.jsx$/.test(file)) return ts.ScriptKind.JSX;
	if (/\.[mc]?js$/.test(file)) return ts.ScriptKind.JS;
	return ts.ScriptKind.TS;
}

export function scanComments(file: string, text: string): SourceComment[] {
	const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, scriptKindFor(file));
	const seen = new Map<number, SourceComment>();
	const record = (ranges: readonly ts.CommentRange[] | undefined) => {
		for (const range of ranges ?? []) {
			if (seen.has(range.pos)) continue;
			const body = text.slice(range.pos, range.end);
			const kind: CommentKind =
				range.kind === ts.SyntaxKind.SingleLineCommentTrivia
					? "line"
					: body.startsWith("/**") && body !== "/**/"
						? "doc"
						: "block";
			seen.set(range.pos, {
				kind,
				start: range.pos,
				end: range.end,
				line: source.getLineAndCharacterOfPosition(range.pos).line + 1,
				text: body,
			});
		}
	};
	const visit = (node: ts.Node) => {
		if (node.kind === ts.SyntaxKind.JsxText) return;
		const children = node.getChildren(source);
		if (children.length === 0) {
			record(ts.getLeadingCommentRanges(text, node.pos));
			record(ts.getTrailingCommentRanges(text, node.end));
			return;
		}
		for (const child of children) visit(child);
	};
	visit(source);
	return [...seen.values()].sort((a, b) => a.start - b.start);
}

export function commentLineCount(comment: SourceComment): number {
	return comment.text.split("\n").length;
}

export interface Tree {
	label: string;
	files: string[];
	read(file: string): string;
	exists(repoPath: string): boolean;
}

function withDirectories(files: string[]): Set<string> {
	const known = new Set<string>();
	for (const file of files) {
		known.add(file);
		const parts = file.split("/");
		for (let i = 1; i < parts.length; i += 1) known.add(parts.slice(0, i).join("/"));
	}
	return known;
}

export function workingTree(): Tree {
	const files = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "-z"], {
		cwd: ROOT,
		encoding: "utf8",
		maxBuffer: 64 * 1024 * 1024,
	})
		.split("\0")
		.filter((file) => file && fs.existsSync(path.join(ROOT, file)));
	const known = withDirectories(files);
	return {
		label: "working tree",
		files,
		read: (file) => fs.readFileSync(path.join(ROOT, file), "utf8"),
		exists: (repoPath) => known.has(repoPath),
	};
}

export function gitTree(ref: string): Tree {
	const files = execFileSync("git", ["ls-tree", "-r", "--name-only", "-z", ref], {
		cwd: ROOT,
		encoding: "utf8",
		maxBuffer: 64 * 1024 * 1024,
	})
		.split("\0")
		.filter(Boolean);
	const known = withDirectories(files);
	return {
		label: ref,
		files,
		read: (file) =>
			execFileSync("git", ["show", `${ref}:${file}`], { cwd: ROOT, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }),
		exists: (repoPath) => known.has(repoPath),
	};
}

export interface ForbiddenDocblock {
	file: string;
	line: number;
	preview: string;
}

export interface BrokenReference {
	file: string;
	line: number;
	target: string;
}

export interface Metrics {
	codeFiles: number;
	docblocks: number;
	forbiddenDocblocks: ForbiddenDocblock[];
	commentLines: number;
	docsFiles: number;
	docsBytes: number;
	agentsBytes: number;
	claudeBytes: number;
	brokenReferences: BrokenReference[];
}

function isCodeFile(file: string): boolean {
	return CODE_ROOTS.some((root) => file.startsWith(`${root}/`)) && CODE_FILE.test(file);
}

function isContextDoc(file: string): boolean {
	if ((CONTEXT_FILES as readonly string[]).includes(file)) return true;
	if (!file.endsWith(".md")) return false;
	return file.startsWith("docs/") || file.startsWith(".claude/skills/");
}

const REPO_TOP_LEVEL = /^(?:app|components|src|lib|electron|scripts|docs|tests|public|\.github|\.claude|\.githooks)\//;
const MARKDOWN_LINK = /\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;
const CODE_SPAN = /`([^`\n]+)`/g;

function referenceTargets(line: string): { target: string; relativeToFile: boolean }[] {
	const targets: { target: string; relativeToFile: boolean }[] = [];
	for (const match of line.replace(CODE_SPAN, "").matchAll(MARKDOWN_LINK)) {
		const raw = match[1]!;
		if (/^(?:[a-z][a-z0-9+.-]*:|#|\/\/)/i.test(raw)) continue;
		targets.push({ target: raw, relativeToFile: true });
	}
	for (const match of line.matchAll(CODE_SPAN)) {
		const raw = match[1]!.trim().replace(/:\d+(?::\d+)?$/, "");
		if (!REPO_TOP_LEVEL.test(raw)) continue;
		if (/[\s*{}<>$|]|\.\.\./.test(raw)) continue;
		targets.push({ target: raw, relativeToFile: false });
	}
	return targets;
}

function brokenReferencesIn(tree: Tree, file: string): BrokenReference[] {
	const broken: BrokenReference[] = [];
	let inFence = false;
	tree
		.read(file)
		.split(/\r?\n/)
		.forEach((line, index) => {
			if (/^\s*(?:```|~~~)/.test(line)) inFence = !inFence;
			if (inFence) return;
			for (const { target, relativeToFile } of referenceTargets(line)) {
				const withoutAnchor = decodeURIComponent(target.split("#")[0]!.split("?")[0]!);
				if (!withoutAnchor) continue;
				const resolved = relativeToFile
					? path.posix.normalize(path.posix.join(path.posix.dirname(file), withoutAnchor))
					: path.posix.normalize(withoutAnchor);
				const repoPath = resolved.replace(/\/$/, "");
				if (repoPath.startsWith("..") || repoPath.startsWith("data/")) continue;
				if (!tree.exists(repoPath)) broken.push({ file, line: index + 1, target });
			}
		});
	return broken;
}

export function measure(tree: Tree): Metrics {
	const metrics: Metrics = {
		codeFiles: 0,
		docblocks: 0,
		forbiddenDocblocks: [],
		commentLines: 0,
		docsFiles: 0,
		docsBytes: 0,
		agentsBytes: 0,
		claudeBytes: 0,
		brokenReferences: [],
	};
	for (const file of tree.files) {
		if (isCodeFile(file)) {
			metrics.codeFiles += 1;
			for (const comment of scanComments(file, tree.read(file))) {
				metrics.commentLines += commentLineCount(comment);
				if (comment.kind !== "doc") continue;
				metrics.docblocks += 1;
				if (!isToolDirective(comment.text)) {
					metrics.forbiddenDocblocks.push({
						file,
						line: comment.line,
						preview: comment.text.replace(/\s+/g, " ").slice(0, 100),
					});
				}
			}
		}
		if (file.startsWith("docs/")) {
			metrics.docsFiles += 1;
			metrics.docsBytes += Buffer.byteLength(tree.read(file));
		}
		if (file === "AGENTS.md") metrics.agentsBytes = Buffer.byteLength(tree.read(file));
		if (file === "CLAUDE.md") metrics.claudeBytes = Buffer.byteLength(tree.read(file));
		if (isContextDoc(file)) metrics.brokenReferences.push(...brokenReferencesIn(tree, file));
	}
	return metrics;
}

function kb(bytes: number): string {
	return `${(bytes / 1024).toFixed(1)} KB`;
}

function change(before: number, after: number): string {
	if (before === 0) return "";
	const percent = ((after - before) / before) * 100;
	return `${percent > 0 ? "+" : ""}${percent.toFixed(1)}%`;
}

export function metricsTable(after: Metrics, before?: Metrics): string {
	const rows: [string, number, (n: number) => string][] = [
		["`/**` docblocks (app, components, src, lib, electron)", after.docblocks, String],
		["Forbidden `/**` docblocks", after.forbiddenDocblocks.length, String],
		["Comment lines (same directories)", after.commentLines, String],
		["`docs/` files", after.docsFiles, String],
		["`docs/` size", after.docsBytes, kb],
		["`AGENTS.md` size", after.agentsBytes, kb],
		["`CLAUDE.md` size", after.claudeBytes, kb],
		["Broken internal references (docs, AGENTS, CLAUDE, skills)", after.brokenReferences.length, String],
	];
	const beforeValues = before
		? [
				before.docblocks,
				before.forbiddenDocblocks.length,
				before.commentLines,
				before.docsFiles,
				before.docsBytes,
				before.agentsBytes,
				before.claudeBytes,
				before.brokenReferences.length,
			]
		: [];
	const header = before
		? "| Metric | Before | After | Change |\n| --- | ---: | ---: | ---: |"
		: "| Metric | Now |\n| --- | ---: |";
	const body = rows.map(([name, value, format], index) => {
		if (!before) return `| ${name} | ${format(value)} |`;
		const previous = beforeValues[index]!;
		return `| ${name} | ${format(previous)} | ${format(value)} | ${change(previous, value)} |`;
	});
	return [header, ...body].join("\n");
}

function parseArgs(argv: string[]) {
	const options = { check: false, list: false, base: undefined as string | undefined };
	for (let i = 0; i < argv.length; i += 1) {
		const arg = argv[i];
		if (arg === "--check" || arg === "--strict") options.check = true;
		else if (arg === "--list") options.list = true;
		else if (arg === "--base") options.base = argv[++i];
		else if (arg?.startsWith("--base=")) options.base = arg.slice("--base=".length);
		else {
			console.error(`unknown argument: ${arg}\nusage: audit-comments-and-docs.ts [--base <ref>] [--list] [--check]`);
			process.exit(2);
		}
	}
	return options;
}

function main() {
	const options = parseArgs(process.argv.slice(2));
	const after = measure(workingTree());
	const before = options.base ? measure(gitTree(options.base)) : undefined;
	console.log(before ? `Comments and docs: ${options.base} -> working tree\n` : "Comments and docs: working tree\n");
	console.log(metricsTable(after, before));

	if (options.list || options.check) {
		for (const docblock of after.forbiddenDocblocks) {
			console.log(`docblock\t${docblock.file}:${docblock.line}\t${docblock.preview}`);
		}
		for (const reference of after.brokenReferences) {
			console.log(`broken-ref\t${reference.file}:${reference.line}\t${reference.target}`);
		}
	}

	if (!options.check) return;
	const failures: string[] = [];
	if (after.forbiddenDocblocks.length > 0) {
		failures.push(
			`${after.forbiddenDocblocks.length} docblocks on this repo's own code (AGENTS.md → Comments): keep only an outside fact, as a // or /* */ comment`,
		);
	}
	if (after.brokenReferences.length > 0) failures.push(`${after.brokenReferences.length} broken internal references`);
	const rulesBytes = after.agentsBytes + after.claudeBytes;
	if (rulesBytes > RULES_MAX_BYTES)
		failures.push(`AGENTS.md and CLAUDE.md are ${kb(rulesBytes)} together, above ${kb(RULES_MAX_BYTES)}`);
	if (failures.length > 0) {
		console.error(`\nFAIL\n- ${failures.join("\n- ")}`);
		process.exit(1);
	}
	console.log("\nOK");
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) main();
