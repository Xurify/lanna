/**
 * Is every grammar claim in a tutor reply true, not only the one asked about? (2026-11-29)
 *
 *   LANNA_AUTH_FILE=<auth.json> tsx scripts/grade-chat-claims.ts <out.json> <eval-chat-explain result.json> ...
 *
 * Reads the replies eval-chat-explain.ts wrote. For each one a grader model
 * (GRADER, default anthropic/claude-opus-5-5:medium) gets the reply, the
 * item's rubric and the reference chapters for it, lists every claim about
 * Slovak (a rule, a reason, a form, an example), and marks each right, wrong
 * or doubtful. Writes every verdict and prints, per input file, the claims
 * found, the wrong ones, and the replies with at least one wrong claim.
 * EVAL_BUDGET_USD (default 3) caps the spend. GRADER=cli:<model> grades through
 * the signed-in `claude` CLI instead of an API key.
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const [outFile, ...inputs] = process.argv.slice(2);
if (!outFile || inputs.length === 0) {
	console.error("usage: tsx scripts/grade-chat-claims.ts <out.json> <eval-chat-explain result.json> ...");
	process.exit(1);
}

const { initAuthEnv } = await import("../src/server/keys.ts");
const { piEngineForSpec } = await import("../src/agent/models.ts");
const { runSubagent } = await import("../src/agent/subagents/pi-run.ts");
initAuthEnv();

const GRADER = process.env.GRADER ?? "anthropic/claude-opus-5-5:medium";
const cliModel = GRADER.startsWith("cli:") ? GRADER.slice(4) : null;
const [provider, id, thinkingLevel] = (/^([^/]+)\/([^:]+):(\w+)$/.exec(GRADER)?.slice(1) ?? []) as [
	string,
	string,
	"medium",
];
const engine = cliModel ? null : piEngineForSpec({ provider, id, thinkingLevel });

function askCli(system: string, prompt: string): Promise<string> {
	const env = { ...process.env };
	delete env.ANTHROPIC_API_KEY;
	return new Promise((resolve) => {
		const child = spawn(
			"claude",
			["-p", "--model", cliModel!, "--tools", '""', "--system-prompt", '"Answer with JSON only."'],
			{
				env,
				shell: process.platform === "win32",
			},
		);
		let out = "";
		child.stdout.on("data", (d) => (out += d));
		child.on("close", () => resolve(out));
		child.stdin.end(`${system}\n\n${prompt}`);
	});
}
const BUDGET = Number(process.env.EVAL_BUDGET_USD ?? 3);
let spent = 0;

const REFERENCES = path.join(ROOT, ".claude/skills/slovak-language/references");
const chapter = (topic: string) => {
	try {
		return `## Reference: ${topic}\n\n${fs.readFileSync(path.join(REFERENCES, `${topic}.md`), "utf8")}`;
	} catch {
		return "";
	}
};

const SYSTEM = `You grade a Slovak tutor's reply for accuracy. You are a careful Slovak linguist. The reference chapters below are checked; trust them over your memory, and use standard Slovak (KSSJ, Pravidlá slovenského pravopisu) where they are silent.

List every claim the reply makes about Slovak: each rule, each reason given for a form ("because ..."), each statement about which case, gender, aspect or ending something takes, each comparison with Czech or another language, and each Slovak example (judge the example as Slovak: spelling, form, word order). Skip claims about English and pure encouragement.

Mark each claim:
- "right": true as stated.
- "wrong": false, or true only with an exception the reply hides in a way that would mislead a learner (e.g. a reason that predicts the wrong form for other words).
- "doubtful": defensible but imprecise, or you cannot tell.

Answer with JSON only: {"claims":[{"claim":"...","verdict":"right|wrong|doubtful","why":"one line, for wrong and doubtful"}]}`;

type Result = {
	id: string;
	rep: number;
	question: string;
	rubric?: string;
	expectedChapter?: string;
	chapters?: string[];
	reply: string;
};
type Claim = { claim: string; verdict: "right" | "wrong" | "doubtful"; why?: string };

async function grade(r: Result): Promise<Claim[] | null> {
	if (spent >= BUDGET) return null;
	const topics = [...new Set([r.expectedChapter, ...(r.chapters ?? []), "grammar-core"].filter(Boolean) as string[])];
	const systemPrompt = `${SYSTEM}\n\n${topics.map(chapter).join("\n\n")}`;
	const prompt = `Learner asked: ${r.question}\n${r.rubric ? `What a right answer must say: ${r.rubric}\n` : ""}\nTutor's reply:\n"""\n${r.reply}\n"""`;
	const text = engine
		? (
				await runSubagent([], {
					role: "researcher",
					engine,
					systemPrompt,
					prompt,
					maxTurns: 1,
					onUsage: (u) => {
						spent += u.cost?.total ?? 0;
					},
				})
			).text
		: await askCli(systemPrompt, prompt);
	const json = /\{[\s\S]*\}/.exec(text)?.[0];
	try {
		return (JSON.parse(json ?? "") as { claims: Claim[] }).claims;
	} catch {
		return null;
	}
}

async function pool<T, R>(list: T[], size: number, fn: (t: T) => Promise<R>): Promise<R[]> {
	const out: R[] = new Array(list.length);
	let next = 0;
	await Promise.all(
		Array.from({ length: size }, async () => {
			while (next < list.length) {
				const i = next++;
				out[i] = await fn(list[i]!);
			}
		}),
	);
	return out;
}

const graded: Record<string, Array<Result & { claims: Claim[] | null }>> = {};
for (const input of inputs) {
	const results = JSON.parse(fs.readFileSync(input, "utf8")) as Result[];
	const claims = await pool(results, 6, grade);
	graded[path.basename(input)] = results.map((r, i) => ({ ...r, claims: claims[i]! }));
	const done = graded[path.basename(input)]!.filter((r) => r.claims);
	const all = done.flatMap((r) => r.claims!);
	const wrong = all.filter((c) => c.verdict === "wrong");
	console.log(
		`${path.basename(input)} | ${done.length} of ${results.length} replies graded | ${all.length} claims | wrong ${wrong.length} | doubtful ${all.filter((c) => c.verdict === "doubtful").length} | replies with a wrong claim ${done.filter((r) => r.claims!.some((c) => c.verdict === "wrong")).length}`,
	);
	for (const r of done)
		for (const c of r.claims!)
			if (c.verdict === "wrong") console.log(`  ${r.id}#${r.rep}: ${c.claim} — ${c.why ?? ""}`);
}
fs.writeFileSync(outFile, JSON.stringify(graded, null, 1));
console.log(`grader spend $${spent.toFixed(3)}${spent >= BUDGET ? " (budget reached, some replies ungraded)" : ""}`);
