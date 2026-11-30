/**
 * Does the chat explain grammar right, and what does reading the reference cost? (2026-11-29)
 *
 *   LANNA_DATA_DIR=<sandbox> LANNA_AUTH_FILE=<auth.json> \
 *     tsx scripts/eval-chat-explain.ts <out-dir> <provider>/<model>:<thinking>[:<variant>] ...
 *
 *   e.g. anthropic/claude-haiku-5-5:medium anthropic/claude-haiku-5-5:medium:ref
 *
 * Asks every question in scripts/eval/chat-explain.json as the first turn of
 * a fresh chat with the real chat agent and its prompt. The variant `ref`
 * adds one rule: read the chapter before any grammar explanation; `skill` adds
 * the slovak-language skill's SKILL.md, and `skillall` that and every reference chapter. Writes
 * one JSON file per config (reply, tools, chapters read, tokens, cost,
 * time) and prints a summary. A person grades each reply against the
 * item's rubric (or grade-chat-claims.ts does). EVAL_REPS asks every question that many
 * times; EVAL_SET=<name> reads chat-explain-<name>.json (heldout, fresh, unseen).
 * Note variants add text to the learner's message the way the server does:
 * `passages` the reference passages for an explanation question, `bank` the
 * checked explanations (curriculum/slovak/explanations.md), and `context` the
 * server's exact helper (bank when matched, passages fallback otherwise); join variants with `+`.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const [outDir, ...configArgs] = process.argv.slice(2);
if (!outDir || configArgs.length === 0 || !process.env.LANNA_DATA_DIR) {
	console.error(
		"usage: LANNA_DATA_DIR=<sandbox> LANNA_AUTH_FILE=<auth.json> tsx scripts/eval-chat-explain.ts <out-dir> <provider>/<model>:<thinking>[:<variant>] ...",
	);
	process.exit(1);
}

const { initAuthEnv } = await import("../src/server/keys.ts");
const { piEngineForSpec } = await import("../src/agent/models.ts");
const { createChatAgent } = await import("../src/agent/teacher-agent.ts");
const { checkSlovak, checkerNote, ownReplyNote } = await import("../src/core/slovak-check.ts");
const { referencePassages } = await import("../src/agent/tools/language.ts");
const { checkedExplanationsFor, explanationContextFor, referencePassagesFor } =
	await import("../src/agent/explanation-bank.ts");
initAuthEnv();

const SKILL_DIR = path.join(ROOT, ".claude/skills/slovak-language");
const skillMain = fs.readFileSync(path.join(SKILL_DIR, "SKILL.md"), "utf8").replace(/^---[\s\S]*?---\r?\n/, "");
const skillChapters = fs
	.readdirSync(path.join(SKILL_DIR, "references"))
	.sort()
	.map((file) => `## Reference: ${file}\n\n${fs.readFileSync(path.join(SKILL_DIR, "references", file), "utf8")}`)
	.join("\n\n");
const SKILL_INTRO =
	"The slovak-language skill follows. Its reference links are chapters you can also read with `slovak_reference`.";

const NOTE_VARIANTS: Record<string, (text: string) => string | null> = {
	bank: (text) => checkedExplanationsFor("slovak", text),
	passages: referencePassagesFor,
	context: explanationContextFor,
};

const VARIANTS: Record<string, string | undefined> = {
	skill: `${SKILL_INTRO}\n\n${skillMain}`,
	skillall: `${SKILL_INTRO}\n\n${skillMain}\n\n${skillChapters}`,
	"": undefined,
	ref: "Before you explain any grammar point (why a form is what it is, or when to use one form rather than another), call `slovak_reference` for its chapter first, even when you feel sure, and explain from what the chapter says. A request for a word or a translation does not need it.",
};

const items = (
	JSON.parse(
		fs.readFileSync(
			path.join(ROOT, `scripts/eval/chat-explain${process.env.EVAL_SET ? `-${process.env.EVAL_SET}` : ""}.json`),
			"utf8",
		),
	) as {
		items: Array<{ id: string; question: string; rubric: string; ref: string }>;
	}
).items;
const REPS = Math.max(1, Number(process.env.EVAL_REPS ?? 1));

interface Usage {
	input?: number;
	output?: number;
	cacheRead?: number;
	cacheWrite?: number;
	cost?: { total?: number };
}

fs.mkdirSync(outDir, { recursive: true });
for (const config of configArgs) {
	const configMatch = /^([^/]+)\/([^:]+):(\w+)(?::([\w+]+))?$/.exec(config);
	if (!configMatch) throw new Error(`bad config ${config}`);
	const [, provider, id, thinkingLevel, variantList = ""] = configMatch as unknown as [
		string,
		string,
		string,
		"low",
		string,
	];
	const variants = variantList.split("+");
	for (const name of variants) {
		if (!(name in VARIANTS) && !(name in NOTE_VARIANTS)) throw new Error(`unknown variant ${name}`);
	}
	const variant = variants.find((name) => name in VARIANTS) ?? "";
	const extraNotes = variants.flatMap((name) => (NOTE_VARIANTS[name] ? [NOTE_VARIANTS[name]] : []));
	const learnerNote = (text: string) =>
		[checkerNote(checkSlovak(text)), ...extraNotes.map((note) => note(text))].filter(Boolean).join("\n\n") || null;
	const runs = items.flatMap((item) => Array.from({ length: REPS }, (_, rep) => ({ item, rep })));
	const ask = async ({ item, rep }: (typeof runs)[number]) => {
		const agent = createChatAgent(
			{ answers: { record: () => {} } },
			{
				engine: piEngineForSpec({ provider, id, thinkingLevel }),
				appContent: VARIANTS[variant],
				noteLearnerText: learnerNote,
				checkReply: ownReplyNote,
			},
		);
		const tools: string[] = [];
		const chapters: string[] = [];
		const queries: string[] = [];
		let input = 0;
		let output = 0;
		let cost = 0;
		agent.subscribe((event) => {
			if (event.type === "tool_execution_start") {
				tools.push(event.toolName);
				if (event.toolName === "slovak_reference") {
					const { topic, query } = event.args as { topic?: string; query?: string };
					if (topic) chapters.push(topic);
					if (query) {
						queries.push(query);
						for (const [, found] of referencePassages(query).matchAll(/^\[(.+?) · /gmu)) chapters.push(found!);
					}
				}
			}
			if (event.type === "message_end" && event.message.role === "assistant") {
				const usage = (event.message as { usage?: Usage }).usage;
				input += (usage?.input ?? 0) + (usage?.cacheRead ?? 0) + (usage?.cacheWrite ?? 0);
				output += usage?.output ?? 0;
				cost += usage?.cost?.total ?? 0;
			}
		});
		const started = Date.now();
		await agent.prompt({ role: "user", content: item.question, timestamp: Date.now() });
		const reply = agent.state.messages
			.filter((msg) => msg.role === "assistant")
			.flatMap((msg) =>
				((msg as { content: Array<{ type: string; text?: string }> }).content ?? [])
					.filter((c) => c.type === "text")
					.map((c) => c.text ?? ""),
			)
			.join("\n\n");
		return {
			id: item.id,
			rep,
			question: item.question,
			rubric: item.rubric,
			expectedChapter: item.ref,
			chapters: [...new Set(chapters)],
			queries,
			tools,
			inputTokens: input,
			outputTokens: output,
			costUsd: cost,
			ms: Date.now() - started,
			reply,
		};
	};
	// The first answer writes the prompt cache; the rest read it, as later turns of a real chat do.
	const first = await ask(runs[0]!);
	const results = [first, ...(await Promise.all(runs.slice(1).map(ask)))];
	fs.writeFileSync(path.join(outDir, `${config.replace(/[/:]/g, "_")}.json`), JSON.stringify(results, null, 1));
	const sum = (f: (r: (typeof results)[number]) => number) => results.reduce((a, r) => a + f(r), 0);
	const read = results.filter((r) => r.chapters.length > 0).length;
	const searched = results.filter((r) => r.queries.length > 0).length;
	const rightChapter = results.filter((r) => r.chapters.includes(r.expectedChapter)).length;
	const times = results.map((r) => r.ms).sort((a, b) => a - b);
	console.log(
		`${config} | ${results.length} answers | searched ${searched}, reached a chapter ${read} (the expected one ${rightChapter}) | input ${Math.round(sum((r) => r.inputTokens) / results.length)} tok/answer | output ${Math.round(sum((r) => r.outputTokens) / results.length)} | $${(sum((r) => r.costUsd) / results.length).toFixed(4)}/answer | median ${(times[times.length >> 1]! / 1000).toFixed(1)} s, max ${(times.at(-1)! / 1000).toFixed(1)} s`,
	);
}
