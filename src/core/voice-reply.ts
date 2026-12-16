export interface VoicePiece {
	text: string;
	lang: "tutor" | string;
}

export const VOICE_PIECE_MAX_CHARS = 600;

const FENCED_BLOCK = /(^|\n)[ \t]*(```|~~~)[^\n]*\n[\s\S]*?(?:\n[ \t]*\2[ \t]*(?=\n|$)|$)/g;
const SPOKEN_SPAN = /`say(?:-([a-z]{2,3}))?:\s*([^`]+?)\s*`/gi;
const SENTENCE_END = /(?<=[.!?…])["”’)\]]*\s+(?=\S)/;

interface ReplyMessage {
	role: string;
	parts: ReadonlyArray<{ type: string; text?: unknown }>;
}

export interface LatestReply {
	asked: number;
	text: string;
}

export function latestReply(messages: readonly ReplyMessage[]): LatestReply {
	let asked = 0;
	let since = 0;
	messages.forEach((message, index) => {
		if (message.role !== "user") return;
		asked += 1;
		since = index + 1;
	});
	const text = messages
		.slice(since)
		.filter((message) => message.role === "assistant")
		.flatMap((message) => message.parts)
		.filter((part) => part.type === "text" && typeof part.text === "string")
		.map((part) => part.text as string)
		.join("\n\n");
	return { asked, text };
}

export const ANSWER_PAUSE_MS = 2000;
export const ANSWER_WAIT_MS = 30_000;
export const SPEAKING_RMS = 0.02;

export type AnswerMove = "wait" | "send" | "close";

export function answerMove(input: { now: number; openedAt: number; heardAt: number; loudAt: number }): AnswerMove {
	if (input.heardAt === 0) return input.now - input.openedAt > ANSWER_WAIT_MS ? "close" : "wait";
	return input.now - Math.max(input.heardAt, input.loudAt) > ANSWER_PAUSE_MS ? "send" : "wait";
}

export function voicePieces(markdown: string, final: boolean): VoicePiece[] {
	const prose = withoutBlocks(markdown);
	const pieces = splitSpoken(prose);
	const lineEnded = /\n\s*$/.test(prose);
	return final || lineEnded ? pieces : pieces.slice(0, -1);
}

function withoutBlocks(markdown: string): string {
	return markdown
		.replace(/\r\n?/g, "\n")
		.replace(FENCED_BLOCK, "$1")
		.replace(/<[^>\n]+>/g, " ")
		.split("\n")
		.filter((line) => !/^\s*\|/.test(line) && !/^\s*([-*_])(\s*\1){2,}\s*$/.test(line))
		.join("\n");
}

function splitSpoken(text: string): VoicePiece[] {
	const pieces: VoicePiece[] = [];
	for (const paragraph of text.split(/\n+/)) {
		let rest = 0;
		for (const match of paragraph.matchAll(SPOKEN_SPAN)) {
			pushProse(pieces, paragraph.slice(rest, match.index));
			const said = match[2]!.trim();
			if (said) pieces.push({ text: said, lang: match[1]?.toLowerCase() ?? "target" });
			rest = match.index! + match[0].length;
		}
		pushProse(pieces, paragraph.slice(rest));
	}
	return pieces;
}

function pushProse(pieces: VoicePiece[], raw: string): void {
	const prose = plainProse(raw);
	if (!/[\p{L}\p{N}]/u.test(prose)) return;
	for (const sentence of prose.split(SENTENCE_END)) {
		for (const chunk of capped(sentence.trim())) {
			if (/[\p{L}\p{N}]/u.test(chunk)) pieces.push({ text: chunk, lang: "tutor" });
		}
	}
}

function plainProse(raw: string): string {
	return raw
		.replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
		.replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
		.replace(/https?:\/\/\S+/g, " ")
		.replace(/^\s{0,3}(?:#{1,6}\s+|>\s?|[-*+]\s+|\d+[.)]\s+)/, "")
		.replace(/`([^`]*)`/g, "$1")
		.replace(/(\*\*|__|~~)(.+?)\1/g, "$2")
		.replace(/(^|[^\p{L}\p{N}])[*_]([^*_\n]+?)[*_](?![\p{L}\p{N}])/gu, "$1$2")
		.replace(/[*_`#]+/g, " ")
		.replace(/\s+/g, " ")
		.trim();
}

function capped(sentence: string): string[] {
	if (sentence.length <= VOICE_PIECE_MAX_CHARS) return [sentence];
	const chunks: string[] = [];
	let rest = sentence;
	while (rest.length > VOICE_PIECE_MAX_CHARS) {
		const window = rest.slice(0, VOICE_PIECE_MAX_CHARS);
		const comma = Math.max(window.lastIndexOf(", "), window.lastIndexOf("; "));
		const space = window.lastIndexOf(" ");
		const cut = comma > VOICE_PIECE_MAX_CHARS / 2 ? comma + 1 : space > 0 ? space : VOICE_PIECE_MAX_CHARS;
		chunks.push(rest.slice(0, cut).trim());
		rest = rest.slice(cut).trim();
	}
	if (rest) chunks.push(rest);
	return chunks;
}
