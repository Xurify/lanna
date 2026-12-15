/**
 * Prints how far Russian and Estonian have come next to Slovak, one row per
 * feature: `bun scripts/language-parity.ts [--root <dir>] [--markdown] [--json] [--no-audit]`.
 * `--root` reads another checkout (an extracted `git archive` of main, say) for a before/after.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { auditAllContent, type ContentAuditReport } from "./audit-content.ts";

const LANGUAGES = ["slovak", "russian", "estonian"] as const;
const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

interface LanguageParity {
	language: string;
	stories: number;
	scenes: number;
	phonologyPairs: number;
	mixupFamilies: number;
	mixupPairs: number;
	checkerRules: number;
	explanations: number;
	picturedWords: number | null;
	auditIssues: number | null;
	lessonsAudited: number | null;
}

function readJson<T>(file: string): T | null {
	return fs.existsSync(file) ? (JSON.parse(fs.readFileSync(file, "utf-8")) as T) : null;
}

function jsonFiles(dir: string): number {
	return fs.existsSync(dir) ? fs.readdirSync(dir).filter((name) => name.endsWith(".json")).length : 0;
}

function checkerRules(root: string, language: string): number {
	const file = path.join(root, "src", "core", `${language}-check.ts`);
	if (!fs.existsSync(file)) return 0;
	return new Set(fs.readFileSync(file, "utf-8").match(/rule: "[a-z-]+"/g) ?? []).size;
}

function explanationEntries(root: string, language: string): number {
	const file = path.join(root, "curriculum", language, "explanations.md");
	if (!fs.existsSync(file)) return 0;
	return fs
		.readFileSync(file, "utf-8")
		.split("\n")
		.filter((line) => line.startsWith("## ")).length;
}

export function languageParity(root: string, audit: ContentAuditReport | null): LanguageParity[] {
	return LANGUAGES.map((language) => {
		const curriculum = path.join(root, "curriculum", language);
		const phonology = readJson<{ pairs?: unknown[] }>(path.join(curriculum, "phonology-pairs.json"));
		const mixups = readJson<{ families?: Array<{ pairs?: unknown[] }> }>(path.join(curriculum, "mixups.json"));
		const stats = audit?.languages.find((s) => s.language === language);
		return {
			language,
			stories: jsonFiles(path.join(curriculum, "stories")),
			scenes: jsonFiles(path.join(curriculum, "scenes")),
			phonologyPairs: phonology?.pairs?.length ?? 0,
			mixupFamilies: mixups?.families?.length ?? 0,
			mixupPairs: (mixups?.families ?? []).reduce((sum, family) => sum + (family.pairs?.length ?? 0), 0),
			checkerRules: checkerRules(root, language),
			explanations: explanationEntries(root, language),
			picturedWords: stats ? stats.mappedPictureWords : null,
			auditIssues: audit ? audit.issues.filter((issue) => issue.language === language).length : null,
			lessonsAudited: stats ? stats.lessonsChecked : null,
		};
	});
}

const ROWS: Array<[label: string, key: Exclude<keyof LanguageParity, "language">]> = [
	["Stories", "stories"],
	["Scripted scenes", "scenes"],
	["Phonology pairs", "phonologyPairs"],
	["Mix-up families", "mixupFamilies"],
	["Mix-up pairs", "mixupPairs"],
	["Grammar check rules", "checkerRules"],
	["Explanation-bank entries", "explanations"],
	["Word-picture words", "picturedWords"],
	["Lessons audited", "lessonsAudited"],
	["audit:content issues", "auditIssues"],
];

function cell(value: number | null): string {
	return value === null ? "–" : String(value);
}

export function parityTable(rows: LanguageParity[], markdown: boolean): string {
	const header = ["", ...rows.map((r) => r.language)];
	const body = ROWS.map(([label, key]) => [label, ...rows.map((r) => cell(r[key]))]);
	if (markdown) {
		return [
			`| ${header.join(" | ")} |`,
			`|${header.map((_, i) => (i === 0 ? " --- " : " ---: ")).join("|")}|`,
			...body.map((line) => `| ${line.join(" | ")} |`),
		].join("\n");
	}
	const widths = header.map((_, i) => Math.max(...[header, ...body].map((line) => line[i]!.length)));
	return [header, ...body]
		.map((line) => line.map((text, i) => (i === 0 ? text.padEnd(widths[i]!) : text.padStart(widths[i]!))).join("  "))
		.join("\n");
}

function main(): void {
	const args = process.argv.slice(2);
	const rootIndex = args.indexOf("--root");
	const root = rootIndex >= 0 && args[rootIndex + 1] ? path.resolve(args[rootIndex + 1]!) : REPO;
	const audit = args.includes("--no-audit") ? null : auditAllContent({ root });
	const rows = languageParity(root, audit);
	if (args.includes("--json")) console.log(JSON.stringify(rows, null, 2));
	else console.log(parityTable(rows, args.includes("--markdown")));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
