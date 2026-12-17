export interface VoicePiece {
	text: string;
	lang: "tutor" | string;
}

export const VOICE_PIECE_MAX_CHARS = 600;

const FENCED_BLOCK = /(^|\n)[ \t]*(```|~~~)[^\n]*\n[\s\S]*?(?:\n[ \t]*\2[ \t]*(?=\n|$)|$)/g;
const SPOKEN_SPAN = /`say(?:-([a-z]{2,3}))?:\s*([^`]+?)\s*`(?:\s*=\s*(?:"[^"\n]*"|“[^”\n]*”))?/gi;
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

export function answerMove(input: {
	now: number;
	openedAt: number;
	heardAt: number;
	loudAt: number;
	activityAt?: number;
}): AnswerMove {
	const lastVoice = Math.max(input.heardAt, input.loudAt, input.activityAt ?? 0);
	if (input.heardAt === 0) {
		if (input.activityAt && input.now - input.activityAt <= ANSWER_PAUSE_MS) return "wait";
		return input.now - input.openedAt > ANSWER_WAIT_MS ? "close" : "wait";
	}
	return input.now - lastVoice > ANSWER_PAUSE_MS ? "send" : "wait";
}

export type ProseVoice = "tutor" | "conversation";

export function voicePieces(markdown: string, final: boolean, proseVoice: ProseVoice = "tutor"): VoicePiece[] {
	const cleaned = withoutBlocks(markdown);
	const prose = final ? cleaned : trimUnclosedInline(cleaned);
	const pieces = splitSpoken(prose, proseVoice);
	const lineEnded = /\n\s*$/.test(prose) && prose === cleaned;
	return final || lineEnded ? pieces : pieces.slice(0, -1);
}

const AUDIO_ROUTE_LABELS: ReadonlyArray<readonly [prefix: string, label: string]> = [
	["/lesson", "lesson"],
	["/listen", "listening"],
	["/exam", "exam"],
	["/speak", "speaking"],
	["/phonology", "ear gym"],
	["/sound", "sound drill"],
	["/catch", "listening"],
	["/speed", "speed drill"],
	["/watch", "video"],
	["/read", "reading"],
	["/review", "review"],
	["/line", "listening"],
	["/alarm", "alarm"],
];

export function voiceAudioRouteReason(pathname: string | null | undefined): string | null {
	if (!pathname) return null;
	for (const [prefix, label] of AUDIO_ROUTE_LABELS) {
		if (pathname === prefix || pathname.startsWith(`${prefix}/`)) return label;
	}
	return null;
}

export function isChatRoute(pathname: string | null | undefined): boolean {
	if (!pathname) return false;
	return pathname === "/chat" || pathname.startsWith("/chat/");
}

export type VoiceSttEngine = "elevenlabs" | "deepgram" | "groq";
export type VoiceSttEngineChoice = "auto" | VoiceSttEngine;
export type VoiceTtsEngineChoice = "auto" | "elevenlabs" | "edge";
export type VoiceMicLanguage = "auto" | "en" | "target";

export const VOICE_TTS_ENGINE_STORAGE_KEY = "lanna-voice-tts-engine";
export const VOICE_STT_ENGINE_STORAGE_KEY = "lanna-voice-stt-engine";

// Deepgram Nova-3 multilingual code-switching ("language=multi") covers these ISO 639-1 codes (Deepgram docs).
const DEEPGRAM_MULTI_CODES = new Set(["en", "es", "fr", "de", "hi", "ru", "pt", "ja", "it", "nl"]);

export function resolveDictationEngine(
	preferred: VoiceSttEngineChoice,
	available: readonly VoiceSttEngine[],
): VoiceSttEngine | null {
	if (preferred !== "auto") return available.includes(preferred) ? preferred : null;
	if (available.includes("deepgram")) return "deepgram";
	if (available.includes("elevenlabs")) return "elevenlabs";
	if (available.includes("groq")) return "groq";
	return null;
}

export function sttLanguageFor(mode: VoiceMicLanguage, targetCode: string, engine: VoiceSttEngine): string {
	if (mode === "en") return "en";
	if (mode === "target") return targetCode;
	if (engine === "deepgram") return DEEPGRAM_MULTI_CODES.has(targetCode) ? "multi" : targetCode;
	return "auto";
}

export interface VoiceTurnContext {
	spoken: true;
	screen?: string;
}

const MAX_SCREEN_CONTEXT_CHARS = 400;

export function parseVoiceTurnContext(raw: unknown): VoiceTurnContext | undefined {
	if (typeof raw !== "object" || raw === null) return undefined;
	const value = raw as Record<string, unknown>;
	if (value.spoken !== true) return undefined;
	const screen =
		typeof value.screen === "string" ? value.screen.replace(/\s+/g, " ").trim().slice(0, MAX_SCREEN_CONTEXT_CHARS) : "";
	return screen ? { spoken: true, screen } : { spoken: true };
}

export function voiceTurnPrompt(context: VoiceTurnContext): string {
	const lines = [
		"# Voice: a conversation, not a lesson",
		"The learner is talking to you out loud and hears your reply read aloud. You are a person to talk with, not a tutor. This overrides every teaching, grading, quizzing and formatting rule above.",
		"",
		"- Talk in the target language, at the learner's level: short, everyday sentences, the way a patient friend talks to someone still learning.",
		"- Keep the conversation going. Answer what they said, add something of your own (an opinion, a small story, a detail), and usually end on one natural question about them or the topic, the kind people ask each other, never a test.",
		"- One to three short sentences, as plain text. No markdown, no lists, no `say:` spans, no quotation marks around words: everything you write is read aloud as it stands, the target language in the target voice and an English sentence in an English voice.",
		"- Never add a translation or a gloss, and never write `=`.",
		'- No teaching: no rules, no grammar words, no explaining what a word means, no exercises, no "try saying", no "answer in full sentences".',
		"- Mistakes: if you understood them, do not correct them and do not repeat their sentence back. Just answer, and where it fits, use the right form naturally in your own sentence. Only if a mistake leaves you unsure what they meant, ask what they meant, in the target language.",
		"- Your own sentences are correct and natural: agreement, case, and the place of short words such as reflexive and auxiliary words. Simple and right beats rich and wrong.",
		"- English only when they speak English, ask what something means, or are clearly lost: then one short English sentence, and back to the target language in the same reply.",
		"- If they ask in English to talk about something, start talking about it in the target language.",
		'- Greet only in your first reply. No praise ("super", "great"), no summaries.',
	];
	if (context.screen) {
		lines.push(`- Currently on the learner's screen: ${context.screen}. Use it only if they bring it up.`);
	}
	return lines.join("\n");
}

function trimUnclosedInline(text: string): string {
	const lastBreak = text.lastIndexOf("\n");
	const head = lastBreak === -1 ? "" : text.slice(0, lastBreak + 1);
	let tail = lastBreak === -1 ? text : text.slice(lastBreak + 1);
	const ticks = tail.match(/`/g)?.length ?? 0;
	if (ticks % 2 === 1) {
		tail = tail.slice(0, tail.lastIndexOf("`"));
	}
	const unclosedLink = /!?\[[^\]]*(?:\]\([^)]*)?$/.exec(tail);
	if (unclosedLink) {
		tail = tail.slice(0, unclosedLink.index);
	}
	return head + tail;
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

function splitSpoken(text: string, proseVoice: ProseVoice): VoicePiece[] {
	const pieces: VoicePiece[] = [];
	for (const paragraph of text.split(/\n+/)) {
		let rest = 0;
		for (const match of paragraph.matchAll(SPOKEN_SPAN)) {
			pushProse(pieces, paragraph.slice(rest, match.index), proseVoice);
			const said = match[2]!.trim();
			if (said) pieces.push({ text: said, lang: match[1]?.toLowerCase() ?? "target" });
			rest = match.index! + match[0].length;
		}
		pushProse(pieces, paragraph.slice(rest), proseVoice);
	}
	return pieces;
}

function pushProse(pieces: VoicePiece[], raw: string, proseVoice: ProseVoice): void {
	const prose = plainProse(raw);
	if (!/[\p{L}\p{N}]/u.test(prose)) return;
	for (const sentence of prose.split(SENTENCE_END)) {
		const lang = proseVoice === "tutor" || looksEnglish(sentence) ? "tutor" : "target";
		for (const chunk of capped(sentence.trim())) {
			if (/[\p{L}\p{N}]/u.test(chunk)) pieces.push({ text: chunk, lang });
		}
	}
}

const ENGLISH_MARKERS = new Set(
	"the is are was were you your it it's means mean meaning what this that of and or where when how word with for my we they can like just have has means called which there here".split(
		" ",
	),
);

export function looksEnglish(sentence: string): boolean {
	if (/[^\x00-\x7F‘’“”…–—]/.test(sentence)) return false;
	const words = sentence.toLowerCase().match(/[a-z']+/g) ?? [];
	const hits = words.filter((word) => ENGLISH_MARKERS.has(word)).length;
	return hits >= 2 || (hits === 1 && words.length <= 3);
}

function plainProse(raw: string): string {
	return raw
		.replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
		.replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
		.replace(/https?:\/\/\S+/g, " ")
		.replace(/^\s*(?:>\s*)*(?:#{1,6}\s+|[-*+]\s+|\d+[.)]\s+)?/, "")
		.replace(/`([^`]*)`/g, "$1")
		.replace(/(^|\s)say(?:-[a-z]{2,3})?:\s*/gi, "$1")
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
