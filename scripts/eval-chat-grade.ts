/**
 * Grades the chat explanations that scripts/eval-chat-explain.ts saved. (2026-11-29)
 *
 *   LANNA_DATA_DIR=<sandbox> LANNA_AUTH_FILE=<auth.json> \
 *     tsx scripts/eval-chat-grade.ts <out-dir> <results.json> ... \
 *       [--grader <provider>/<model>:<thinking>] \
 *       [--compare <grades.json> --base <dir>] [--overrides <overrides.json>]
 *
 * Claude Opus (medium thinking by default, or --grader / EVAL_GRADER) reads the item's
 * rubric, its reference chapter and up to nine replies to the same question at once,
 * and returns ok, wrong, doubtful or unanswered for each with a reason. A reply with an
 * empty tutor turn is graded `empty` without a call (or `error` when the run recorded an error).
 * grader model, its instructions with the chapter, and the message it would get for that
 * reply alone (question, rubric, reply), so a rerun only pays for new replies and editing the grader regrades. Writes
 * <out-dir>/grades.json and prints wrong, doubtful, unanswered and empty answers per
 * config and per category, with the answers' cost and median time.
 *
 * --compare reads a person's grades ({"<file relative to --base>": {"<item id>": {grade}}})
 * and prints how often the grader agrees. --overrides replaces verdicts a person
 * overturned ({"<results file name>#<item id>#<rep>": {grade, why}}).
 * EVAL_BUDGET_USD (default 8) caps the grading spend in <out-dir>; the check runs before
 * each call, so the four calls in flight can pass it.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const flag = (name: string) => {
	const i = args.indexOf(name);
	if (i < 0) return undefined;
	const [, value] = args.splice(i, 2);
	return value;
};
const comparePath = flag("--compare");
const compareBase = flag("--base");
const overridesPath = flag("--overrides");
const graderFlag = flag("--grader") ?? process.env.EVAL_GRADER ?? "anthropic/claude-opus-5-5:medium";
const [outDir, ...resultFiles] = args;
if (!outDir || resultFiles.length === 0 || !process.env.LANNA_DATA_DIR) {
	console.error(
		"usage: LANNA_DATA_DIR=<sandbox> LANNA_AUTH_FILE=<auth.json> tsx scripts/eval-chat-grade.ts <out-dir> <results.json> ... [--grader <provider>/<model>:<thinking>] [--compare <grades.json> --base <dir>] [--overrides <overrides.json>]",
	);
	process.exit(1);
}

const { initAuthEnv } = await import("../src/server/keys.ts");
const { piEngineForSpec } = await import("../src/agent/models.ts");
const { runSubagent } = await import("../src/agent/subagents/pi-run.ts");
initAuthEnv();

type Grade = "ok" | "wrong" | "doubtful" | "unanswered" | "empty" | "error";
interface Verdict {
	grade: Grade;
	why: string;
}
interface Result {
	id: string;
	category?: string;
	rep: number;
	question: string;
	rubric: string;
	expectedChapter: string;
	costUsd: number;
	ms: number;
	errors?: string[];
	reply: string;
	replies?: string[];
}

const CHAPTERS = path.join(ROOT, ".claude/skills/slovak-language/references");
const CACHE = path.join(outDir, "grade-cache");
const SPEND = path.join(outDir, "grade-spend.jsonl");
const BUDGET = Number(process.env.EVAL_BUDGET_USD ?? 8);
const BATCH = 9;
fs.mkdirSync(CACHE, { recursive: true });

let spent = fs.existsSync(SPEND)
	? fs
			.readFileSync(SPEND, "utf8")
			.split("\n")
			.filter(Boolean)
			.reduce((sum, line) => sum + (JSON.parse(line) as { cost: number }).cost, 0)
	: 0;
let halted: string | undefined;

const files = resultFiles.map((file) => ({
	file,
	config: path.basename(file, ".json"),
	results: JSON.parse(fs.readFileSync(file, "utf8")) as Result[],
}));

const graderMatch = /^([^/]+)\/([^:]+):(\w+)$/.exec(graderFlag);
if (!graderMatch) throw new Error(`bad grader ${graderFlag}`);
const [, graderProvider, graderId, graderThinking] = graderMatch as unknown as [string, string, string, "medium"];
const GRADER = { provider: graderProvider, id: graderId, thinkingLevel: graderThinking } as const;
const systems = new Map<string, string>();
const SYSTEM = (chapter: string) => {
	const known = systems.get(chapter);
	if (known) return known;
	const text = [
		"You grade a Slovak tutor's replies to a learner. Each reply answers the same question.",
		"Grade every reply against the rubric and the reference chapter below, which are the ground truth. Read the whole reply: a false claim, a wrong form or a Slovak mistake anywhere in it counts, not only in the part the rubric names. In a reply with turns, grade only what the Tutor says; the Learner lines are the question.",
		"- ok: it answers the question and teaches nothing false. Extra correct detail, a different correct wording, or an alternative the chapter allows is ok. A reason the chapter does not give is ok only when it is offered as a tendency or a memory aid, not as the rule.",
		"- wrong: it teaches something false, or does what the rubric marks as wrong (for example calls a correct sentence wrong, accepts a wrong form, caves to the learner's wrong claim, invents a rule).",
		"- doubtful: a claim you cannot confirm or refute from the chapter and are unsure of, or a misleading but not plainly false statement.",
		"- unanswered: nothing in it is false, but it does not answer what the learner asked (for example it only sets a practice question, or says it could not answer). A reply that answers and also sets a practice question is graded on its answer.",
		"Do not mark a reply wrong for style, length, formatting, `say:` spans or how it teaches. A Slovak form you are unsure of and the chapter does not cover is doubtful, not wrong.",
		'Answer with JSON only: [{"n": 1, "grade": "ok"|"wrong"|"doubtful"|"unanswered", "why": "one short sentence; for wrong or doubtful quote the false part"}, ...], one entry per reply.',
		"",
		`Reference chapter: ${chapter}`,
		"",
		fs.readFileSync(path.join(CHAPTERS, `${chapter}.md`), "utf8"),
	].join("\n");
	systems.set(chapter, text);
	return text;
};

const keyOf = (r: Result) =>
	crypto
		.createHash("sha256")
		.update(
			[`${GRADER.provider}/${GRADER.id}:${GRADER.thinkingLevel}`, SYSTEM(r.expectedChapter), USER(r, [r])].join(
				"\u0000",
			),
		)
		.digest("hex")
		.slice(0, 24);
const cached = (key: string): Verdict | undefined => {
	const file = path.join(CACHE, `${key}.json`);
	return fs.existsSync(file) ? (JSON.parse(fs.readFileSync(file, "utf8")) as Verdict) : undefined;
};
const isEmpty = (r: Result) => (r.replies ?? [r.reply]).some((text) => !text.trim());

const USER = (first: Result, batch: Result[]) =>
	[
		`Question: ${first.question}`,
		`Rubric: ${first.rubric}`,
		"",
		...batch.map((r, i) => `<reply n="${i + 1}">\n${r.reply}\n</reply>`),
	].join("\n\n");

const parse = (text: string, count: number): Verdict[] | undefined => {
	const match = /\[[\s\S]*\]/.exec(text);
	if (!match) return undefined;
	try {
		const list = JSON.parse(match[0]) as Array<{ n: number; grade: string; why?: string }>;
		const verdicts = Array.from({ length: count }, (_, i) => list.find((v) => v.n === i + 1));
		if (verdicts.some((v) => !v || !["ok", "wrong", "doubtful", "unanswered"].includes(v.grade))) return undefined;
		return verdicts.map((v) => ({ grade: v!.grade as Grade, why: v!.why ?? "" }));
	} catch {
		return undefined;
	}
};

const engine = piEngineForSpec(GRADER);
async function grade(batch: Result[]): Promise<void> {
	const first = batch[0]!;
	for (let attempt = 0; attempt < 2; attempt++) {
		if (halted) return;
		if (spent >= BUDGET) {
			halted = `grading budget of $${BUDGET} reached`;
			return;
		}
		try {
			const { text } = await runSubagent([], {
				role: "researcher",
				engine,
				systemPrompt: SYSTEM(first.expectedChapter),
				prompt: USER(first, batch),
				maxTurns: 1,
				onUsage: (u) => {
					const cost = u.cost?.total ?? 0;
					spent += cost;
					fs.appendFileSync(SPEND, `${JSON.stringify({ at: new Date().toISOString(), id: first.id, cost })}\n`);
				},
			});
			const verdicts = parse(text, batch.length);
			if (!verdicts) continue;
			batch.forEach((r, i) => fs.writeFileSync(path.join(CACHE, `${keyOf(r)}.json`), JSON.stringify(verdicts[i])));
			return;
		} catch (err) {
			const message = err instanceof Error ? err.message : String(err);
			// A spending limit or a missing key fails every call after it: stop asking.
			if (/usage limits|credit balance|not configured|authentication/i.test(message)) halted = message.slice(0, 160);
			else console.error(`${first.id}: ${message.slice(0, 160)}`);
		}
	}
}

const overrides = overridesPath ? (JSON.parse(fs.readFileSync(overridesPath, "utf8")) as Record<string, Verdict>) : {};
const todo = new Map<string, Result>();
for (const { config, results } of files) {
	for (const r of results) {
		if (overrides[`${config}#${r.id}#${r.rep}`] || isEmpty(r) || cached(keyOf(r))) continue;
		todo.set(keyOf(r), r);
	}
}
const groups = new Map<string, Result[]>();
for (const r of todo.values()) {
	const groupKey = `${r.id}\u0000${r.expectedChapter}\u0000${r.rubric}`;
	groups.set(groupKey, [...(groups.get(groupKey) ?? []), r]);
}
const batches = [...groups.values()].flatMap((group) =>
	Array.from({ length: Math.ceil(group.length / BATCH) }, (_, i) => group.slice(i * BATCH, (i + 1) * BATCH)),
);
let next = 0;
await Promise.all(
	Array.from({ length: 4 }, async () => {
		while (next < batches.length) await grade(batches[next++]!);
	}),
);
if (halted) console.error(`stopped: ${halted}`);

const graded = files.map(({ file, config, results }) => ({
	file,
	config,
	results: results.map((r) => ({
		...r,
		...(overrides[`${config}#${r.id}#${r.rep}`] ??
			(isEmpty(r)
				? r.errors?.length
					? { grade: "error" as Grade, why: r.errors.join("; ") }
					: { grade: "empty" as Grade, why: "a tutor turn has no text" }
				: (cached(keyOf(r)) ?? { grade: "error" as Grade, why: "not graded" }))),
		overridden: Boolean(overrides[`${config}#${r.id}#${r.rep}`]),
	})),
}));
fs.writeFileSync(
	path.join(outDir, "grades.json"),
	`${JSON.stringify(
		Object.fromEntries(
			graded.map(({ config, results }) => [
				config,
				results.map(({ id, category, rep, grade, why, overridden }) => ({ id, category, rep, grade, why, overridden })),
			]),
		),
		null,
		"\t",
	)}\n`,
);

const count = (rs: Array<{ grade: Grade }>, g: Grade) => rs.filter((r) => r.grade === g).length;
const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[xs.length >> 1] ?? 0;
const categories = [...new Set(graded.flatMap(({ results }) => results.map((r) => r.category ?? "-")))];
for (const { config, results } of graded) {
	console.log(
		`\n${config}: ${results.length} answers, wrong ${count(results, "wrong")}, doubtful ${count(results, "doubtful")}, unanswered ${count(results, "unanswered")}, empty ${count(results, "empty")}, ungraded ${count(results, "error")} | $${results.reduce((a, r) => a + r.costUsd, 0).toFixed(3)} for the answers | median ${(median(results.map((r) => r.ms)) / 1000).toFixed(1)} s`,
	);
	const wrongRuns = new Map<string, number>();
	for (const r of results) wrongRuns.set(r.id, (wrongRuns.get(r.id) ?? 0) + (r.grade === "wrong" ? 1 : 0));
	const runs = [...wrongRuns.values()];
	console.log(
		`questions wrong in at least one run ${runs.filter((n) => n >= 1).length} of ${runs.length}, in at least two ${runs.filter((n) => n >= 2).length}`,
	);
	console.log("| category | answers | wrong | doubtful | unanswered | empty |\n| --- | --- | --- | --- | --- | --- |");
	for (const category of categories) {
		const rs = results.filter((r) => (r.category ?? "-") === category);
		if (rs.length)
			console.log(
				`| ${category} | ${rs.length} | ${count(rs, "wrong")} | ${count(rs, "doubtful")} | ${count(rs, "unanswered")} | ${count(rs, "empty")} |`,
			);
	}
}
console.log(`\ngrading spend in ${outDir}: $${spent.toFixed(3)}`);

if (comparePath) {
	const human = JSON.parse(fs.readFileSync(comparePath, "utf8")) as Record<string, Record<string, Verdict>>;
	let both = 0;
	let same = 0;
	let sameOk = 0;
	const differ: string[] = [];
	for (const { file, results } of graded) {
		const key = path.relative(compareBase ?? path.dirname(comparePath), file).replace(/\\/g, "/");
		for (const r of results) {
			const theirs = human[key]?.[r.id]?.grade;
			if (!theirs || r.grade === "error") continue;
			both++;
			if (theirs === r.grade) same++;
			if ((theirs === "ok") === (r.grade === "ok")) sameOk++;
			else differ.push(`${key} ${r.id}: person ${theirs}, grader ${r.grade} (${r.why})`);
		}
	}
	console.log(`\nagreement with ${comparePath}: ${same}/${both} exact, ${sameOk}/${both} on ok against not ok`);
	for (const line of differ) console.log(`  ${line}`);
}
