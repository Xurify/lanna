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
 * time) and prints a summary. scripts/eval-chat-grade.ts grades each reply against the
 * item's rubric. EVAL_REPS asks every question that many times; EVAL_SET=heldout
 * reads chat-explain-heldout.json, questions the prompt's list of known traps does not cover,
 * and EVAL_SET=broad reads chat-explain-broad.json. An item with `turns` in place of
 * `question` sends them in order to one chat and records each turn's reply.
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
const { slovakLookup } = await import("../src/agent/lexicon.ts");
const { checkerNote, checkSlovak } = await import("../src/core/slovak-check.ts");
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
		items: Array<{
			id: string;
			category?: string;
			question?: string;
			turns?: string[];
			rubric: string;
			ref: string;
		}>;
	}
).items;
const REPS = Math.max(1, Number(process.env.EVAL_REPS ?? 1));
const CONCURRENCY = Math.max(1, Number(process.env.EVAL_CONCURRENCY ?? 16));

interface Usage {
	input?: number;
	output?: number;
	cacheRead?: number;
	cacheWrite?: number;
	cost?: { total?: number };
}

fs.mkdirSync(outDir, { recursive: true });
for (const config of configArgs) {
	const m = /^([^/]+)\/([^:]+):(\w+)(?::(\w+))?$/.exec(config);
	if (!m) throw new Error(`bad config ${config}`);
	const [, provider, id, thinkingLevel, variant = ""] = m as unknown as [string, string, string, "low", string];
	if (!(variant in VARIANTS)) throw new Error(`unknown variant ${variant}`);
	const runs = items.flatMap((item) => Array.from({ length: REPS }, (_, rep) => ({ item, rep })));
	const ask = async ({ item, rep }: (typeof runs)[number]) => {
		const agent = createChatAgent(
			{ answers: { record: () => {} } },
			{
				engine: piEngineForSpec({ provider, id, thinkingLevel }),
				noteLearnerText: (text) => checkerNote(checkSlovak(text, slovakLookup() ?? undefined)),
				appContent: VARIANTS[variant],
			},
		);
		const tools: string[] = [];
		const chapters: string[] = [];
		let input = 0;
		let output = 0;
		let cost = 0;
		const errors: string[] = [];
		agent.subscribe((event) => {
			if (event.type === "tool_execution_start") {
				tools.push(event.toolName);
				if (event.toolName === "slovak_reference") chapters.push((event.args as { topic?: string }).topic ?? "?");
			}
			if (event.type === "message_end" && event.message.role === "assistant") {
				const usage = (event.message as { usage?: Usage }).usage;
				input += (usage?.input ?? 0) + (usage?.cacheRead ?? 0) + (usage?.cacheWrite ?? 0);
				output += usage?.output ?? 0;
				cost += usage?.cost?.total ?? 0;
				const error = (event.message as { errorMessage?: string }).errorMessage;
				if (error) errors.push(error.slice(0, 200));
			}
		});
		const turns = item.turns ?? [item.question ?? ""];
		const replies: string[] = [];
		const started = Date.now();
		for (const turn of turns) {
			const before = agent.state.messages.length;
			try {
				await agent.prompt({ role: "user", content: turn, timestamp: Date.now() });
			} catch (err) {
				errors.push((err instanceof Error ? err.message : String(err)).slice(0, 200));
				break;
			}
			replies.push(
				agent.state.messages
					.slice(before)
					.filter((msg) => msg.role === "assistant")
					.flatMap((msg) =>
						((msg as { content: Array<{ type: string; text?: string }> }).content ?? [])
							.filter((c) => c.type === "text")
							.map((c) => c.text ?? ""),
					)
					.join("\n\n"),
			);
		}
		while (replies.length < turns.length) replies.push("");
		const reply =
			turns.length === 1
				? replies[0]!
				: replies.map((text, n) => `[Turn ${n + 1}] Learner: ${turns[n]}\n\nTutor: ${text}`).join("\n\n");
		return {
			id: item.id,
			category: item.category,
			rep,
			question: turns.join(" / "),
			turns,
			replies,
			rubric: item.rubric,
			expectedChapter: item.ref,
			chapters,
			tools,
			inputTokens: input,
			outputTokens: output,
			costUsd: cost,
			ms: Date.now() - started,
			errors,
			reply,
		};
	};
	// The first answer writes the prompt cache; the rest read it, as later turns of a real chat do.
	const first = await ask(runs[0]!);
	const rest: Awaited<ReturnType<typeof ask>>[] = [];
	let next = 1;
	await Promise.all(
		Array.from({ length: CONCURRENCY }, async () => {
			while (next < runs.length) {
				const i = next++;
				rest[i - 1] = await ask(runs[i]!);
			}
		}),
	);
	const results = [first, ...rest];
	fs.writeFileSync(
		path.join(outDir, `${config.replace(/[/:]/g, "_")}.json`),
		`${JSON.stringify(results, null, "\t")}\n`,
	);
	const sum = (f: (r: (typeof results)[number]) => number) => results.reduce((a, r) => a + f(r), 0);
	const read = results.filter((r) => r.chapters.length > 0).length;
	const rightChapter = results.filter((r) => r.chapters.includes(r.expectedChapter)).length;
	const times = results.map((r) => r.ms).sort((a, b) => a - b);
	console.log(
		`${config} | ${results.length} answers | read a chapter ${read} (right one ${rightChapter}) | input ${Math.round(sum((r) => r.inputTokens) / results.length)} tok/answer | output ${Math.round(sum((r) => r.outputTokens) / results.length)} | $${(sum((r) => r.costUsd) / results.length).toFixed(4)}/answer | median ${(times[times.length >> 1]! / 1000).toFixed(1)} s, max ${(times.at(-1)! / 1000).toFixed(1)} s`,
	);
}
