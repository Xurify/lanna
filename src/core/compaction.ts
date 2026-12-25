import type { AgentMessage } from "@earendil-works/pi-agent-core";
import type { AssistantMessage } from "@earendil-works/pi-ai";
import { newMessageId, type LannaMarkerMessage, type LannaMessage } from "./chat-messages.ts";

export const RECENT_TOKENS = 20_000;
export const REPLY_ROOM_TOKENS = 16_000;

// OpenAI and Anthropic both put English prose near four characters a token; an image is charged like 1,200 tokens.
const CHARACTERS_PER_TOKEN = 4;
const IMAGE_CHARACTERS = 4_800;
const LONGEST_RESULT = 2_000;

const SUMMARY_INTRODUCTION =
	"[EARLIER IN THIS CHAT] The start of this conversation was replaced by the summary below. The messages after it are complete.";

export interface CompactionDetails {
	firstKeptMessageId: string;
	tokensBefore: number;
	model?: string;
	at: string;
}

export type SummaryMarker = LannaMarkerMessage & { details: CompactionDetails };

type AnyMessage = LannaMessage | AgentMessage;

function charactersIn(value: unknown): number {
	if (typeof value === "string") return value.length;
	if (Array.isArray(value)) return value.reduce<number>((sum, block) => sum + charactersIn(block), 0);
	if (typeof value !== "object" || value === null) return 0;
	const block = value as Record<string, unknown>;
	if (block.type === "image") return IMAGE_CHARACTERS;
	if (block.type === "toolCall") return charactersIn(block.name) + JSON.stringify(block.arguments ?? {}).length;
	return charactersIn(block.text) + charactersIn(block.thinking);
}

export function roughTokens(message: AnyMessage): number {
	const { content, sections, toolsAdded } = message as { content?: unknown; sections?: object; toolsAdded?: unknown };
	const instructions =
		charactersIn(Object.values(sections ?? {})) + (toolsAdded ? JSON.stringify(toolsAdded).length : 0);
	return Math.ceil((charactersIn(content) + instructions) / CHARACTERS_PER_TOKEN);
}

function roughTotal(messages: readonly AnyMessage[]): number {
	return messages.reduce((sum, message) => sum + roughTokens(message), 0);
}

export function measuredTokens(messages: readonly LannaMessage[]): number | null {
	const last = messages.findLastIndex((message) => isSummary(message) || reportedTokens(message) > 0);
	const measured = last < 0 ? 0 : reportedTokens(messages[last]!);
	return measured === 0 ? null : measured + roughTotal(messages.slice(last + 1));
}

function reportedTokens(message: LannaMessage): number {
	if (message.role !== "assistant") return 0;
	const { stopReason, usage } = message as LannaMessage & AssistantMessage;
	if (!usage || stopReason === "error" || stopReason === "aborted") return 0;
	return usage.totalTokens || usage.input + usage.output + usage.cacheRead + usage.cacheWrite;
}

function isSummary(message: LannaMessage): message is SummaryMarker & LannaMessage {
	if (message.role !== "custom" || message.customType !== "compaction") return false;
	return typeof (message.details as Partial<CompactionDetails> | null)?.firstKeptMessageId === "string";
}

export function activeCompactionOf(messages: readonly LannaMessage[]): SummaryMarker | null {
	return messages.findLast(isSummary) ?? null;
}

export function firstKeptIndex(messages: readonly LannaMessage[]): number {
	const summary = activeCompactionOf(messages);
	if (!summary) return 0;
	return Math.max(
		0,
		messages.findIndex((message) => message.id === summary.details.firstKeptMessageId),
	);
}

export function whereToCut(messages: readonly LannaMessage[], recentTokens = RECENT_TOKENS): number {
	const start = firstKeptIndex(messages);
	const fits = (index: number) =>
		roughTotal(messages.slice(index).filter((message) => !isSummary(message))) <= recentTokens;
	if (fits(start)) return start;
	const starting = (role: LannaMessage["role"]) =>
		messages.flatMap((message, index) => (index > start && message.role === role ? [index] : []));
	const questions = starting("user");
	const steps = starting("assistant");
	return questions.find(fits) ?? steps.find(fits) ?? questions.at(-1) ?? start;
}

export function newCompactionMarker(summary: string, details: CompactionDetails): SummaryMarker {
	return {
		id: newMessageId(),
		role: "custom",
		customType: "compaction",
		content: `${SUMMARY_INTRODUCTION}\n\n${summary.trim()}`,
		display: true,
		details,
		timestamp: Date.now(),
	};
}

function transcriptLine(message: LannaMessage): string {
	switch (message.role) {
		case "user":
			return `LEARNER: ${plainText(message.content)}`;
		case "assistant": {
			const said = message.content.flatMap((block) => {
				if (block.type === "text") return [block.text];
				return block.type === "toolCall" ? [`<${block.name} ${JSON.stringify(block.arguments)}>`] : [];
			});
			return said.length > 0 ? `TUTOR: ${said.join("\n")}` : "";
		}
		case "toolResult": {
			const text = plainText(message.content);
			const shown = text.length > LONGEST_RESULT ? `${text.slice(0, LONGEST_RESULT)}… (cut)` : text;
			return `${message.isError ? "FAILED " : ""}RESULT of ${message.toolName}: ${shown}`;
		}
		case "custom":
			return message.content && !isSummary(message) ? `NOTE: ${message.content}` : "";
		default:
			return "";
	}
}

function plainText(content: string | readonly { type: string; text?: string }[]): string {
	if (typeof content === "string") return content;
	return content.map((block) => (block.type === "text" ? block.text : `(${block.type})`)).join("\n");
}

export function summaryPrompt(messages: readonly LannaMessage[], cut: number): string {
	const earlier = activeCompactionOf(messages);
	const transcript = messages.slice(firstKeptIndex(messages), cut).map(transcriptLine).filter(Boolean).join("\n\n");
	return `A language tutor and a learner have been talking for a long time. Write the notes the tutor will read in place of the start of that conversation. The tutor will not see the start again, and will see everything after it in full.

Use these three headings, in this order.

## What the learner can and cannot do yet
The longest part. For each word, form or rule that came up: what the learner wrote, whether it was right, what they mixed it up with, and whether a later answer shows it is fixed. Quote their own sentences. Say which mistakes are still open.

## What was explained
Each explanation in a line: what it was about, which example or comparison made it click, and which one did not.

## Where the conversation stands
The question the learner still has to answer, anything the tutor promised to come back to, and what was about to happen next.

Write only what the conversation shows. Leave out praise and guesses. Keep words of the language being learned exactly as written, with their accents, and keep file paths and unit names exact.
${earlier ? `\n<notes_so_far>\n${earlier.content}\n</notes_so_far>\n\nThe notes so far cover what came before this conversation. Carry over what is still true.\n` : ""}
<conversation>
${transcript}
</conversation>`;
}
