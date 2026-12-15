/**
 * What the tutor reads before every turn, and how often its checked grammar bank
 * answers a learner's question. Deterministic, no model call, under a second.
 *
 *   npx tsx scripts/audit-tutor-prompts.ts [--json]
 *
 * Prompt: bytes and estimated tokens of the base chat system prompt per language
 * profile, split by fragment. Tokens are estimated as UTF-8 bytes / 4 (no
 * tokenizer is bundled); compare them with each other, not with a bill.
 *
 * Banks: for every scripts/eval/chat-explain*.json set, how many questions the
 * keyword matcher finds an entry for, and, for items labeled with `bank` (the
 * entry id a right match picks, or null when no entry covers the question),
 * how many top matches are that entry. A set's top-level `profile` picks the
 * bank; sets without one are Slovak.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
(process.env as Record<string, string | undefined>).NODE_ENV ??= "test";
process.env.LANNA_DATA_DIR ??= fs.mkdtempSync(path.join(os.tmpdir(), "lanna-audit-"));

const { withProfile } = await import("../config.ts");
const { listSourceSegments } = await import("../src/agent/prompt-segments.ts");
const { composeInstructions } = await import("../src/agent/teacher-agent.ts");
const { matchExplanations, parseExplanationBank } = await import("../src/core/explanation-bank.ts");
const { isExplanationQuestion } = await import("../src/core/explain-question.ts");

const PROFILES = ["slovak", "russian", "estonian"] as const;
const bytes = (text: string) => Buffer.byteLength(text, "utf8");
const estimatedTokens = (text: string) => Math.round(bytes(text) / 4);

interface PromptRow {
	profile: string;
	bytes: number;
	estimatedTokens: number;
	fragments: Array<{ file: string; bytes: number }>;
}

function promptRows(): PromptRow[] {
	return PROFILES.map((profile) =>
		withProfile(profile, () => {
			const composed = composeInstructions("chat");
			const fragments = listSourceSegments("chat").map((segment) => ({
				file: segment.path,
				bytes: bytes(fs.readFileSync(segment.file, "utf8").trim()),
			}));
			return { profile, bytes: bytes(composed), estimatedTokens: estimatedTokens(composed), fragments };
		}),
	);
}

interface EvalItem {
	id: string;
	question?: string;
	turns?: string[];
	bank?: string | null;
}

interface BankRow {
	set: string;
	profile: string;
	items: number;
	explanationQuestions: number;
	matched: number;
	labeled: number;
	rightTop: number;
	wrongNotes: number;
	missed: string[];
	misrouted: string[];
}

function bankRows(): BankRow[] {
	const evalDir = path.join(ROOT, "scripts", "eval");
	const banks = new Map<string, ReturnType<typeof parseExplanationBank>>();
	const bankFor = (profile: string) => {
		if (!banks.has(profile)) {
			const file = path.join(ROOT, "curriculum", profile, "explanations.md");
			banks.set(profile, fs.existsSync(file) ? parseExplanationBank(fs.readFileSync(file, "utf8")) : []);
		}
		return banks.get(profile)!;
	};
	return fs
		.readdirSync(evalDir)
		.filter((file) => /^chat-explain(?:-[\w-]+)?\.json$/u.test(file))
		.sort()
		.map((file) => {
			const set = JSON.parse(fs.readFileSync(path.join(evalDir, file), "utf8")) as {
				profile?: string;
				items: EvalItem[];
			};
			const profile = set.profile ?? "slovak";
			const bank = bankFor(profile);
			const row: BankRow = {
				set: file.replace(/^chat-explain-?|\.json$/gu, "") || "core",
				profile,
				items: set.items.length,
				explanationQuestions: 0,
				matched: 0,
				labeled: 0,
				rightTop: 0,
				wrongNotes: 0,
				missed: [],
				misrouted: [],
			};
			for (const item of set.items) {
				const question = item.question ?? item.turns?.[0] ?? "";
				if (!isExplanationQuestion(question)) continue;
				row.explanationQuestions += 1;
				const top = matchExplanations(bank, question, 1)[0]?.id ?? null;
				if (top) row.matched += 1;
				if (item.bank === undefined) continue;
				row.labeled += 1;
				if (top === item.bank) row.rightTop += 1;
				else if (item.bank === null) {
					row.wrongNotes += 1;
					row.misrouted.push(`${item.id}→${top}`);
				} else if (top === null) row.missed.push(`${item.id} (${item.bank})`);
				else {
					row.wrongNotes += 1;
					row.misrouted.push(`${item.id}→${top} (want ${item.bank})`);
				}
			}
			return row;
		});
}

function bankSizes() {
	return PROFILES.map((profile) => {
		const file = path.join(ROOT, "curriculum", profile, "explanations.md");
		const text = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
		return { profile, entries: text ? parseExplanationBank(text).length : 0, bytes: bytes(text) };
	});
}

const prompts = promptRows();
const banks = bankRows();
const sizes = bankSizes();

if (process.argv.includes("--json")) {
	console.log(JSON.stringify({ prompts, banks, sizes }, null, 2));
} else {
	const pct = (part: number, whole: number) => (whole ? `${((100 * part) / whole).toFixed(1)}%` : "-");
	console.log("Base chat system prompt (tokens estimated as bytes / 4)\n");
	console.log("| Profile | Bytes | Est. tokens |\n| --- | ---: | ---: |");
	for (const row of prompts) console.log(`| ${row.profile} | ${row.bytes} | ${row.estimatedTokens} |`);
	console.log("\n| Fragment | Bytes |\n| --- | ---: |");
	const seen = new Set<string>();
	for (const fragment of prompts.flatMap((row) => row.fragments)) {
		if (seen.has(fragment.file)) continue;
		seen.add(fragment.file);
		console.log(`| ${fragment.file} | ${fragment.bytes} |`);
	}
	console.log("\nExplanation banks\n");
	console.log("| Profile | Entries | Bytes |\n| --- | ---: | ---: |");
	for (const row of sizes) console.log(`| ${row.profile} | ${row.entries} | ${row.bytes} |`);
	console.log(
		"\n| Set | Profile | Items | Explanation questions | Keyword match | Labeled | Right top match | Wrong note |\n| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |",
	);
	for (const row of banks) {
		console.log(
			`| ${row.set} | ${row.profile} | ${row.items} | ${row.explanationQuestions} | ${row.matched} (${pct(row.matched, row.explanationQuestions)}) | ${row.labeled} | ${row.labeled ? `${row.rightTop} (${pct(row.rightTop, row.labeled)})` : "-"} | ${row.labeled ? row.wrongNotes : "-"} |`,
		);
	}
	for (const row of banks) {
		if (row.missed.length) console.log(`\n${row.set} missed: ${row.missed.join(", ")}`);
		if (row.misrouted.length) console.log(`${row.set} wrong note: ${row.misrouted.join(", ")}`);
	}
}
