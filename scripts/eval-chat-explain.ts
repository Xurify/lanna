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
 * time) and prints a summary. scripts/eval-chat-grade.ts or scripts/grade-chat-claims.ts
 * grades each reply against the item's rubric. EVAL_REPS asks every question that
 * many times; EVAL_SET=<name> reads chat-explain-<name>.json (heldout, fresh,
 * unseen, broad, russian, estonian). A set's top-level `profile` (or EVAL_PROFILE)
 * picks the language: its prompt, bank and skill; the Slovak checker and
 * `language_reference` apply to Slovak only. An item with `turns` in place of `question` sends them in order
 * to one chat and records each turn's reply. Note variants add text to the
 * learner's message the way the server does: `passages` the reference passages
 * for an explanation question, `bank` the checked explanations
 * (curriculum/<profile>/explanations.md), and `context` the server's exact helper
 * (bank when matched, passages fallback otherwise); join variants with `+`.
 * `routed` runs `resolveExplainTurn` (verbatim delivery + `xhigh` unmatched boost).
 */
import type { AgentMessage, ThinkingLevel } from "@earendil-works/pi-agent-core";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { ExplainTurnDecision } from "../src/agent/explain-turn.ts";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const [outDir, ...configArgs] = process.argv.slice(2);
if (!outDir || configArgs.length === 0 || !process.env.LANNA_DATA_DIR) {
	console.error(
		"usage: LANNA_DATA_DIR=<sandbox> LANNA_AUTH_FILE=<auth.json> tsx scripts/eval-chat-explain.ts <out-dir> <provider>/<model>:<thinking>[:<variant>] ...",
	);
	process.exit(1);
}

interface EvalItem {
	id: string;
	category?: string;
	question?: string;
	turns?: string[];
	rubric: string;
	ref: string;
}
const evalSet = JSON.parse(
	fs.readFileSync(
		path.join(ROOT, `scripts/eval/chat-explain${process.env.EVAL_SET ? `-${process.env.EVAL_SET}` : ""}.json`),
		"utf8",
	),
) as { profile?: string; items: EvalItem[] };
const SKILL_FOLDERS: Record<string, string> = {
	slovak: "slovak-language",
	russian: "russian-language",
	estonian: "eesti-language",
};
const PROFILE = process.env.EVAL_PROFILE ?? evalSet.profile ?? "slovak";
if (!SKILL_FOLDERS[PROFILE]) throw new Error(`unknown profile ${PROFILE}`);
const IS_SLOVAK = PROFILE === "slovak";
process.env.LANNA_PROFILE = PROFILE;

const { initAuthEnv } = await import("../src/server/keys.ts");
const { engineForExplainDecision, resolveExplainTurn } = await import("../src/agent/explain-turn.ts");
const { piEngineForSpec, withThinkingLevel } = await import("../src/agent/models.ts");
const { createChatAgent } = await import("../src/agent/teacher-agent.ts");
const { slovakLookup } = await import("../src/agent/lexicon.ts");
const { checkSlovak, checkerNote, ownReplyNote } = await import("../src/core/slovak-check.ts");
const { referencePassages } = await import("../src/agent/tools/language.ts");
const { checkedExplanationsFor, explanationContextFor, referencePassagesFor } =
	await import("../src/agent/explanation-bank.ts");
initAuthEnv();

const SKILL_DIR = path.join(ROOT, ".claude/skills", SKILL_FOLDERS[PROFILE]);
const skillMain = fs.readFileSync(path.join(SKILL_DIR, "SKILL.md"), "utf8").replace(/^---[\s\S]*?---\r?\n/, "");
const skillChapters = fs
	.readdirSync(path.join(SKILL_DIR, "references"))
	.sort()
	.map((file) => `## Reference: ${file}\n\n${fs.readFileSync(path.join(SKILL_DIR, "references", file), "utf8")}`)
	.join("\n\n");
const SKILL_INTRO = IS_SLOVAK
	? "The slovak-language skill follows. Its reference links are chapters you can also read with `language_reference`."
	: `The ${SKILL_FOLDERS[PROFILE]} skill follows.`;

const NOTE_VARIANTS: Record<string, (text: string) => string | null> = {
	bank: (text) => checkedExplanationsFor(PROFILE, text),
	passages: (text) => referencePassagesFor(text, PROFILE),
	context: (text) => explanationContextFor(text, PROFILE),
};

const VARIANTS: Record<string, string | undefined> = {
	skill: `${SKILL_INTRO}\n\n${skillMain}`,
	skillall: `${SKILL_INTRO}\n\n${skillMain}\n\n${skillChapters}`,
	"": undefined,
	ref: "Before you explain any grammar point (why a form is what it is, or when to use one form rather than another), call `language_reference` for its chapter first, even when you feel sure, and explain from what the chapter says. A request for a word or a translation does not need it.",
};

const allItems = evalSet.items;
const onlyIds = process.env.EVAL_ONLY
	? new Set(
			process.env.EVAL_ONLY.split(",")
				.map((id) => id.trim())
				.filter(Boolean),
		)
	: null;
const items = onlyIds ? allItems.filter((item) => onlyIds.has(item.id)) : allItems;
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
	const configMatch = /^([^/]+)\/([^:]+):(\w+)(?::([\w+]+))?$/.exec(config);
	if (!configMatch) throw new Error(`bad config ${config}`);
	const [, provider, id, thinkingLevel, variantList = ""] = configMatch as unknown as [
		string,
		string,
		string,
		"low",
		string,
	];
	const variants = variantList ? variantList.split("+") : [""];
	for (const name of variants) {
		if (name !== "routed" && !(name in VARIANTS) && !(name in NOTE_VARIANTS)) {
			throw new Error(`unknown variant ${name}`);
		}
	}
	const routed = variants.includes("routed");
	const variant = variants.find((name) => name in VARIANTS) ?? "";
	const extraNotes = variants.flatMap((name) => (NOTE_VARIANTS[name] ? [NOTE_VARIANTS[name]] : []));
	const lookup = IS_SLOVAK ? (slovakLookup() ?? undefined) : undefined;
	const slovakCheckNote = (text: string) => (IS_SLOVAK ? checkerNote(checkSlovak(text, lookup)) : null);
	const learnerNote = (text: string) =>
		[slovakCheckNote(text), ...extraNotes.map((note) => note(text))].filter(Boolean).join("\n\n") || null;
	const runs = items.flatMap((item) => Array.from({ length: REPS }, (_, rep) => ({ item, rep })));
	const baseEngine = piEngineForSpec({ provider, id, thinkingLevel: thinkingLevel as ThinkingLevel });
	const routerEngine = withThinkingLevel(baseEngine, "off");
	const ask = async ({ item, rep }: (typeof runs)[number]) => {
		const started = Date.now();
		let input = 0;
		let output = 0;
		let cost = 0;
		const tools: string[] = [];
		const chapters: string[] = [];
		const queries: string[] = [];
		const errors: string[] = [];
		const turns = item.turns ?? [item.question ?? ""];
		const replies: string[] = [];
		const routes: Array<{ id: string | null; exact: boolean; kind: string }> = [];
		let history: AgentMessage[] = [];
		const priorAssistantTexts: string[] = [];
		const recentLines: string[] = [];

		for (const turn of turns) {
			let explainDecision: ExplainTurnDecision | undefined;
			if (routed) {
				explainDecision = await resolveExplainTurn({
					profile: PROFILE,
					question: turn,
					routerEngine,
					priorAssistantTexts,
					recentContext: recentLines.slice(-2).join("\n") || undefined,
					onUsage: (stepUsage) => {
						input += (stepUsage.input ?? 0) + (stepUsage.cacheRead ?? 0) + (stepUsage.cacheWrite ?? 0);
						output += stepUsage.output ?? 0;
						cost += stepUsage.cost?.total ?? 0;
					},
				});
				routes.push(
					explainDecision.kind === "verbatim"
						? { id: explainDecision.entry.id, exact: true, kind: "verbatim" }
						: explainDecision.kind === "guided"
							? { id: explainDecision.entry?.id ?? null, exact: false, kind: "guided" }
							: { id: null, exact: false, kind: "normal" },
				);
			}
			const turnEngine = explainDecision ? engineForExplainDecision(baseEngine, explainDecision) : baseEngine;
			const turnNote = (text: string) => {
				if (!routed) return learnerNote(text);
				const explanation =
					explainDecision?.kind === "guided" && text === turn
						? explainDecision.note
						: explanationContextFor(text, PROFILE);
				return [slovakCheckNote(text), explanation].filter(Boolean).join("\n\n") || null;
			};
			const agent = createChatAgent(
				{ answers: { record: () => {} } },
				{
					engine: turnEngine,
					messages: history,
					appContent: VARIANTS[variant],
					noteLearnerText: turnNote,
					checkReply:
						explainDecision?.kind === "verbatim" || !IS_SLOVAK
							? undefined
							: (replyText, learnerText) => ownReplyNote(replyText, learnerText, lookup),
				},
			);
			agent.subscribe((event) => {
				if (event.type === "tool_execution_start") {
					tools.push(event.toolName);
					if (event.toolName === "language_reference") {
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
					const messageError = (event.message as { errorMessage?: string }).errorMessage;
					if (messageError) errors.push(messageError.slice(0, 200));
				}
			});
			const before = agent.state.messages.length;
			try {
				await agent.prompt({ role: "user", content: turn, timestamp: Date.now() });
			} catch (error) {
				errors.push((error instanceof Error ? error.message : String(error)).slice(0, 200));
				break;
			}
			const replyText = agent.state.messages
				.slice(before)
				.filter((msg) => msg.role === "assistant")
				.flatMap((msg) =>
					((msg as { content: Array<{ type: string; text?: string }> }).content ?? [])
						.filter((c) => c.type === "text")
						.map((c) => c.text ?? ""),
				)
				.join("\n\n");
			replies.push(replyText);
			history = agent.state.messages;
			if (replyText) priorAssistantTexts.push(replyText);
			if (turn.trim()) recentLines.push(`user: ${turn.slice(0, 200)}`);
			if (replyText.trim()) recentLines.push(`assistant: ${replyText.slice(0, 200)}`);
		}
		while (replies.length < turns.length) replies.push("");
		const reply =
			turns.length === 1
				? replies[0]!
				: replies.map((text, n) => `[Turn ${n + 1}] Learner: ${turns[n]}\n\nTutor: ${text}`).join("\n\n");
		const firstRoute = routes[0];
		return {
			id: item.id,
			category: item.category,
			rep,
			question: turns.join(" / "),
			turns,
			replies,
			rubric: item.rubric,
			expectedChapter: item.ref,
			...(firstRoute ? { route: firstRoute, ...(routes.length > 1 ? { routes } : {}) } : {}),
			chapters: [...new Set(chapters)],
			queries,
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
	const searched = results.filter((r) => r.queries.length > 0).length;
	const rightChapter = results.filter((r) => r.chapters.includes(r.expectedChapter)).length;
	const verbatimCount = results.filter((r) => r.route?.kind === "verbatim").length;
	const routeSummary = routed ? ` | verbatim ${verbatimCount}/${results.length}` : "";
	const times = results.map((r) => r.ms).sort((a, b) => a - b);
	console.log(
		`${config} | ${results.length} answers${routeSummary} | searched ${searched}, reached a chapter ${read} (the expected one ${rightChapter}) | input ${Math.round(sum((r) => r.inputTokens) / results.length)} tok/answer | output ${Math.round(sum((r) => r.outputTokens) / results.length)} | $${(sum((r) => r.costUsd) / results.length).toFixed(4)}/answer | median ${(times[times.length >> 1]! / 1000).toFixed(1)} s, max ${(times.at(-1)! / 1000).toFixed(1)} s`,
	);
}
