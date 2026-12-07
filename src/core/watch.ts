/**
 * Watch (2026-10-28; Xurify: "input YouTube videos in and the
 * app helps turn that into comprehensible input or like a guided video,
 * but video format (so like double subtitles — so I see both as I
 * watch)") — the pure model behind the Watch task: a YouTube video the
 * learner chose, its Slovak captions cut into lines a listener can hold,
 * every line translated and every word glossed against the lexicon, a
 * pre-watch pass that says how much of it the learner knows and teaches
 * the unknown words worth having first, a step mode that plays one line
 * at a time with the text hidden until asked for, a short comprehension
 * check at the end, and a log of what was understood on the first
 * unaided listen (the listening-speed signal the milestone page reads).
 *
 * Why this shape:
 *   - Real video is the input the learner actually wants (Slovak
 *     YouTube), and the one that was out of reach: the stated gap is
 *     catching the words but not assembling the meaning fast enough — a
 *     parsing-speed problem, not a vocabulary one. So the core of the
 *     task is "listen first, then reveal", one line at a time, with
 *     replay and slow-down before the text (Chang & Millett 2014: repeated
 *     listening with the text as support, not substitute).
 *   - Coverage still decides whether the video is input or noise (van
 *     Zeeland & Schmitt 2013: ~95% known for comfortable listening; the
 *     Listen task's LISTEN_FLOOR is the app's own, a little below). The pre-watch pass measures it with the
 *     same known-words estimate the Read and Listen tasks use, says so
 *     plainly, and pre-teaches the unknown words that recur (Webb 2007:
 *     meeting a word before the text lifts comprehension of the text).
 *   - Dual subtitles while watching (L2 + L1) help comprehension and word
 *     learning more than L2-only for learners below the video's level
 *     (Danan 2004; Vanderplank 2016); hiding the L1 line in step mode
 *     keeps the task from becoming reading.
 *   - Nothing is downloaded: the video plays in YouTube's own embedded
 *     player; only the caption track (what YouTube serves to every
 *     viewer) is fetched, translated once and kept.
 *
 * Browser-safe: types, URL parsing, caption parsing, the line cutter, the
 * coverage and pre-teach rules, XP, the listening-speed summary. The
 * fetching, translation and files live in src/server/watch*.ts and
 * src/store/videos.ts.
 */

import type { Lang } from "./onboarding.ts";
import type { Cefr } from "./curriculum.ts";
import { LISTEN_FLOOR } from "./listen.ts";
import { type StoryQuestion, type StoryToken, type StoryUsage, type StoryWord } from "./reading.ts";

// ─── The video record ───────────────────────────────────────────────────────

/** One caption cue as YouTube serves it (seconds). */
export interface CaptionCue {
	start: number;
	dur: number;
	text: string;
	/** Second each word of `text` starts, when the track gives word times
	 *  (YouTube's automatic json3 captions do). */
	at?: number[];
	/** Indexes of the words of `text` where a new speaker starts: YouTube
	 *  marks one with ">>" (and `isSpeakerChange` in json3). */
	turns?: number[];
}

/** One line of the guided video: a stretch of speech short enough to hold
 *  in the ear, with its times, translation and glossed words. */
export interface VideoSegment {
	i: number;
	start: number;
	end: number;
	sk: string;
	en: string;
	tokens: StoryToken[];
	/** Foreign captions (Czech for Slovak): the line as a speaker of the
	 *  learner's language would say it, the model's rendering the known-word
	 *  share was measured on (E53). Absent on videos kept before it was kept. */
	rendered?: string;
}

export type CaptionSource = "captions" | "auto-captions" | "transcription";

export interface VideoSourceInfo {
	kind: CaptionSource;
	/** The caption track's language code ("sk"). */
	trackLang: string;
	trackName?: string;
	/** How the track was obtained. */
	via: "watch-page" | "innertube" | "yt-dlp" | "deepgram" | "whisper" | "elevenlabs" | "test";
}

/** An unknown word worth meeting before the video: it recurs, or it is
 *  common Slovak the learner has not met yet. */
export interface PreTeachWord extends StoryWord {
	/** Times it appears in the video. */
	count: number;
	rank?: number;
	cat?: string;
	/** The first line it appears in (segment index) and that line. */
	at: number;
	example: string;
}

export interface VideoRecord {
	/** The YouTube video id (11 characters). */
	id: string;
	lang: string;
	url: string;
	title: string;
	channel?: string;
	/** The channel's id, so its name can link to it; videos kept before it was kept get it from the picks' check of the same video. */
	channelId?: string;
	durationSec: number;
	source: VideoSourceInfo;
	/** The learner's level when the video was prepared (the questions'
	 *  plan follows it). */
	level: Cefr;
	createdAt: string;
	segments: VideoSegment[];
	questions: StoryQuestion[];
	preTeach: PreTeachWord[];
	/** Share of running words the learner knows (0..1): studied, or a
	 *  grammar word, name or number. */
	coverage: number;
	/** The share a learner at the level is expected to know, the words the
	 *  level assumes included. Absent on videos kept before it was measured. */
	expected?: number;
	/** Which measuring rule `coverage` and `expected` came from (MEASURE_VERSION).
	 *  A kept video with an older one is measured again from its stored lines. */
	measure?: number;
	/** When `coverage` was last measured; a video measured before the learner
	 *  marked words as known (E71) is measured again from its stored lines. */
	measuredAt?: string;
	wordCount: number;
	/** Distinct dictionary words the learner has not met. */
	unknownCount: number;
	/** What the translation and the questions cost. */
	usage: StoryUsage;
	/** Where the translation (`en` on each line) came from. */
	translatedBy: "model" | "none";
	/** The language the lines were translated into. Absent = English. */
	translatedInto?: Lang;
	/** Lines the model could not translate back into its answer: they keep
	 *  their Slovak and have an empty translation. Absent when none. */
	untranslated?: number;
	/** Why the last translation failed, the provider and model named. Cleared by a translation that works. */
	translationError?: string;
	/** Set when only a stretch of the video was prepared (src/core/fragments.ts):
	 *  `durationSec`, the lines and the coverage are the stretch's, and this says
	 *  where it sits in the whole video, whose length is `ofSec`. */
	fragment?: { startSec: number; endSec: number; ofSec: number };
	/** Foreign captions: coverage, the word counts and the pre-teach words come
	 *  from a model's Slovak rendering of the lines (the lines shown stay as
	 *  captioned), so the share is an estimate. */
	coverageEstimated?: boolean;
}

export interface VideoIndexEntry {
	id: string;
	title: string;
	channel?: string;
	/** The channel's id, so its name can link to it; videos kept before it was kept get it from the picks' check of the same video. */
	channelId?: string;
	durationSec: number;
	level: Cefr;
	createdAt: string;
	coverage: number;
	measure?: number;
	wordCount: number;
	segments: number;
	preTeach: string[];
	source: CaptionSource;
	model: string;
	/** The video's language and its caption track's. Absent on older lines,
	 *  which the store fills in on first read. */
	lang?: string;
	trackLang?: string;
	/** The share is an estimate from a Slovak rendering of foreign captions. */
	estimated?: boolean;
	/** Only a stretch of the video was prepared (VideoRecord.fragment). */
	fragment?: { startSec: number; endSec: number; ofSec: number };
}

/** Captions in another language than the video's (Czech for Slovak). */
export function foreignCaptions(v: { lang?: string; trackLang?: string }): boolean {
	return !!v.lang && !!v.trackLang && v.lang !== v.trackLang;
}

/** What the known-word share means for a video: "exact" when the captions
 *  are in its language; "estimated" for foreign captions measured on a Slovak
 *  rendering of them (src/server/watch-translate.ts renderInLanguage); "none" for
 *  foreign captions kept before that existed (Czech words matched against
 *  Slovak would read far too low). */
export function coverageKind(v: {
	lang?: string;
	trackLang?: string;
	estimated?: boolean;
}): "exact" | "estimated" | "none" {
	return !foreignCaptions(v) ? "exact" : v.estimated ? "estimated" : "none";
}

/** How one line went in step mode. */
export interface SegmentStat {
	i: number;
	words: number;
	/** The line's length in seconds. */
	sec: number;
	replays: number;
	/** Played slowed down at least once. */
	slow: boolean;
	/** The Slovak text or the meaning was shown before the verdict. */
	revealed: boolean;
	/** "first": understood on the first unaided listen; "after": after a
	 *  replay, a slow-down or the text; "no": not understood. */
	got: "first" | "after" | "no";
}

export type WatchMode = "step" | "flow";

export interface WatchLogEntry {
	/** The minutes the day counted for this watching: the measured playing time, capped. */
	minutes?: number;
	/** The playing time the client measured, in ms (`ms` is the wall-clock time since the start). */
	activeMs?: number;
	videoId: string;
	at: string;
	day: string;
	ms?: number;
	mode: WatchMode;
	/** Lines in the video, and how they went (step mode; zeros in flow). */
	segments: number;
	gotFirst: number;
	gotAfter: number;
	missed: number;
	replays: number;
	slowed: number;
	/** The comprehension check. */
	correct: number;
	total: number;
	answers: number[];
	/** Words tapped for a gloss (slugs; words the dictionary lacks by text). */
	tapped: string[];
	/** Words sent to the review deck by this watching. */
	queued: string[];
	xp: number;
	stats: SegmentStat[];
}

export interface VideoLibraryEntry extends VideoIndexEntry {
	watches: number;
	lastWatchedAt?: string;
	lastScore?: { correct: number; total: number };
	/** Share of lines got on the first listen, last time (step mode). */
	lastGotFirst?: number;
}

/** What GET /api/watch answers. */
export interface WatchState {
	library: VideoLibraryEntry[];
	/** A model is configured, so a video can be translated and questioned. */
	canPrepare: boolean;
	/** The language a video prepared now is translated into (Settings → Learning). */
	translateInto: Lang;
	/** yt-dlp and a Deepgram key are available: a video without captions
	 *  can be transcribed from its audio. */
	canTranscribe: boolean;
	/** Videos being prepared right now, with the step they are at. */
	preparing: Array<{ id: string; stage: PrepareStage }>;
	/** Videos watched today. */
	watchedToday: number;
}

export type PrepareStage = "captions" | "transcribing" | "translating" | "questions" | "saving" | "done" | "error";

export const PREPARE_STAGE_LINE: Record<PrepareStage, string> = {
	captions: "Fetching the captions from YouTube",
	transcribing: "No captions — transcribing the audio",
	translating: "Translating every line (one AI request)",
	questions: "Writing the comprehension questions",
	saving: "Glossing every word and saving",
	done: "Ready",
	error: "Something went wrong",
};

// ─── URLs ───────────────────────────────────────────────────────────────────

const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
const SPOTIFY_ID = /^sp_([A-Za-z0-9]{22})$/;
const TIKTOK_ID = /^tt_(\d{15,21})$/;

export function isSpotifyId(id: string): boolean {
	return SPOTIFY_ID.test(id);
}

export function isTikTokId(id: string): boolean {
	return TIKTOK_ID.test(id);
}

/** Media Lanna downloads and plays from its own folder (a Spotify track, a
 *  TikTok clip), as opposed to a video in YouTube's player. */
export function isDownloadedMediaId(id: string): boolean {
	return isSpotifyId(id) || isTikTokId(id);
}

/** Whether a caption track's address is one YouTube served, so a player response cannot point the server at another host. */
export function isYouTubeCaptionUrl(raw: string): boolean {
	try {
		const url = new URL(raw);
		return (
			url.protocol === "https:" &&
			!url.username &&
			!url.password &&
			(url.hostname === "youtube.com" || url.hostname.endsWith(".youtube.com")) &&
			url.pathname.startsWith("/api/timedtext")
		);
	} catch {
		return false;
	}
}

/** The video id in a pasted YouTube link (watch, youtu.be, shorts, embed,
 *  live, a bare id), a Spotify track or a TikTok video link, or null. */
export function parseVideoUrl(input: string): string | null {
	const s = input.trim();
	if (VIDEO_ID.test(s) || SPOTIFY_ID.test(s) || TIKTOK_ID.test(s)) return s;
	const spUri = /^spotify:track:([A-Za-z0-9]{22})$/i.exec(s);
	if (spUri) return `sp_${spUri[1]!}`;
	let u: URL;
	try {
		u = new URL(/^[a-z]+:\/\//i.test(s) ? s : `https://${s}`);
	} catch {
		return null;
	}
	const host = u.hostname.toLowerCase().replace(/^(www|m|music)\./, "");
	const ok = (v: string | null | undefined) => (v && VIDEO_ID.test(v) ? v : null);
	if (host === "youtu.be") return ok(u.pathname.slice(1).split("/")[0]);
	if (host === "youtube.com" || host === "youtube-nocookie.com") {
		const v = ok(u.searchParams.get("v"));
		if (v) return v;
		const m = /^\/(?:shorts|embed|live|v)\/([A-Za-z0-9_-]{11})(?:[/?#]|$)/.exec(u.pathname);
		if (m) return m[1]!;
	}
	if (host === "open.spotify.com" || host === "spotify.com") {
		const m = /^\/(?:intl-[a-z-]+\/)?track\/([A-Za-z0-9]{22})(?:[/?#]|$)/.exec(u.pathname);
		if (m) return `sp_${m[1]!}`;
	}
	if (host === "tiktok.com") {
		const m = /^\/(?:@[\w.-]+\/video|embed(?:\/v2)?|v)\/(\d{15,21})(?:\.html)?(?:[/?#]|$)/.exec(u.pathname);
		if (m) return `tt_${m[1]!}`;
	}
	return null;
}

export function mediaHostName(id: string): "Spotify" | "TikTok" | "YouTube" {
	return isSpotifyId(id) ? "Spotify" : isTikTokId(id) ? "TikTok" : "YouTube";
}

export function openOnLabel(id: string): string {
	return `Open on ${mediaHostName(id)}`;
}

const TIKTOK_HANDLE = /^@[\w.-]+$/;

/** The `@handle` in a pasted TikTok video link, or undefined. */
export function tikTokHandleIn(input: string): string | undefined {
	return /tiktok\.com\/(@[\w.-]+)\/video\//i.exec(input)?.[1];
}

/** The page of a video. A TikTok link needs the uploader's `@handle` (its `channel`);
 *  without one it falls back to `tiktok.com/@/video/…`, which yt-dlp reads but people cannot share. */
export function videoUrl(id: string, channel?: string): string {
	if (isSpotifyId(id)) return `https://open.spotify.com/track/${id.slice(3)}`;
	if (isTikTokId(id)) {
		const handle = channel && TIKTOK_HANDLE.test(channel) ? channel : "@";
		return `https://www.tiktok.com/${handle}/video/${id.slice(3)}`;
	}
	return `https://www.youtube.com/watch?v=${id}`;
}

// ─── Caption formats ────────────────────────────────────────────────────────

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

export function decodeEntities(s: string): string {
	return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
		if (e[0] === "#") {
			const code = e[1]?.toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
			return Number.isFinite(code) ? String.fromCodePoint(code) : m;
		}
		return ENTITIES[e.toLowerCase()] ?? m;
	});
}

const SOUND_PAREN_RE =
	/\((?:music|applause|laughter|cheering|sighs?|groans?|clapping|singing|hudba|smiech|potlesk|smích|музыка|аплодисменты|смех|вздох|muusika|aplaus|naer|ohkab)(?:\s+[^)]{1,40})?\)/gi;

const HAS_CAPTION_MARKUP_RE = /[&<[(♪♫♬>\n-]/;

function cleanCaptionText(raw: string, arrows = false): string {
	if (!HAS_CAPTION_MARKUP_RE.test(raw)) return raw.replace(/\s+/g, " ").trim();
	let text = raw.includes("&") ? decodeEntities(raw) : raw;
	if (text.includes("\n")) text = text.replace(/(\p{L})-\s*\n\s*(\p{Ll})/gu, "$1$2");
	if (text.includes("<")) text = text.replace(/<br\s*\/?>/gi, " ").replace(/<[^>]+>/g, "");
	if (text.includes("[")) text = text.replace(/\[[^\]]{1,80}\]/g, " ");
	if (text.includes("(")) text = text.replace(SOUND_PAREN_RE, " ");
	if (/[♪♫♬]/.test(text)) text = text.replace(/[♪♫♬]+/g, " ");
	if (text.includes(">>")) text = text.replace(/>>+/g, arrows ? " >> " : " ");
	return text.replace(/\s+/g, " ").trim();
}

function withTurns(raw: string): { text: string; turns: number[]; trailingTurn: boolean } {
	const words: string[] = [];
	const turns: number[] = [];
	for (const token of wordsOf(cleanCaptionText(raw, true))) {
		if (token !== ">>") words.push(token);
		else if (turns.at(-1) !== words.length) turns.push(words.length);
	}
	const trailingTurn = turns.includes(words.length);
	return { text: words.join(" "), turns: turns.filter((turnIndex) => turnIndex < words.length), trailingTurn };
}

function cueOf(
	start: number,
	dur: number,
	raw: string,
	at?: number[],
	leadingTurn = false,
): { cue: CaptionCue | null; trailingTurn: boolean } {
	const { text, turns, trailingTurn } = withTurns(raw);
	if (!text || !/[\p{L}\p{N}]/u.test(text)) return { cue: null, trailingTurn: trailingTurn || leadingTurn };
	const mergedTurns = leadingTurn && !turns.includes(0) ? [0, ...turns] : turns;
	return {
		cue: {
			start,
			dur,
			text,
			...(at && at.length === wordsOf(text).length ? { at } : {}),
			...(mergedTurns.length ? { turns: mergedTurns } : {}),
		},
		trailingTurn,
	};
}

export function parseJson3(text: string): CaptionCue[] {
	let raw: unknown;
	try {
		raw = JSON.parse(text);
	} catch {
		return [];
	}
	const events = (raw as { events?: unknown })?.events;
	if (!Array.isArray(events)) return [];
	const cues: CaptionCue[] = [];
	let pendingTurn = false;
	for (const event of events as Array<{
		tStartMs?: unknown;
		dDurationMs?: unknown;
		segs?: unknown;
		aAppend?: unknown;
	}>) {
		if (!Array.isArray(event.segs)) continue;
		const segs = event.segs as Array<{ utf8?: unknown; tOffsetMs?: unknown; isSpeakerChange?: unknown }>;
		const segText = (seg: (typeof segs)[number]) =>
			`${seg.isSpeakerChange === 1 ? " >> " : ""}${typeof seg.utf8 === "string" ? seg.utf8 : ""}`;
		const start = typeof event.tStartMs === "number" ? event.tStartMs / 1000 : NaN;
		if (!Number.isFinite(start)) continue;
		const dur = typeof event.dDurationMs === "number" ? event.dDurationMs / 1000 : 0;
		const at: number[] = [];
		let perWord = true;
		for (const seg of segs) {
			const timestamp = start + (typeof seg.tOffsetMs === "number" ? seg.tOffsetMs / 1000 : 0);
			const segWords = wordsOf(cleanCaptionText(segText(seg)));
			if (segWords.length > 1) perWord = false;
			for (const _word of segWords) at.push(timestamp);
		}
		const built = cueOf(start, dur, segs.map(segText).join(""), perWord ? at : undefined, pendingTurn);
		pendingTurn = built.trailingTurn;
		const cue = built.cue;
		if (!cue) continue;
		const prev = cues.at(-1);
		if (event.aAppend === 1 && prev) {
			const offset = wordsOf(prev.text).length;
			const turns = [...(prev.turns ?? []), ...(cue.turns ?? []).map((turnIndex) => turnIndex + offset)];
			if (prev.at && cue.at) prev.at = [...prev.at, ...cue.at];
			else delete prev.at;
			if (turns.length) prev.turns = turns;
			prev.text = `${prev.text} ${cue.text}`;
			prev.dur = Math.max(prev.dur, start + dur - prev.start);
			continue;
		}
		cues.push(cue);
	}
	return cues;
}

/** Cues as json3, the shape a transcript is cached in, with each word's time when the cue has them. */
export function cuesToJson3(cues: readonly CaptionCue[]): string {
	return JSON.stringify({
		events: cues.map((c) => {
			const words = wordsOf(c.text);
			const turns = new Set(c.turns);
			const said = (w: string, k: number) => `${k ? " " : ""}${turns.has(k) ? ">> " : ""}${w}`;
			const segs =
				c.at && c.at.length === words.length
					? words.map((w, k) => ({
							utf8: said(w, k),
							...(k ? { tOffsetMs: Math.round((c.at![k]! - c.start) * 1000) } : {}),
						}))
					: [{ utf8: words.map(said).join("") }];
			return { tStartMs: Math.round(c.start * 1000), dDurationMs: Math.round(c.dur * 1000), segs };
		}),
	});
}

export function parseTimedTextXml(text: string): CaptionCue[] {
	const cues: CaptionCue[] = [];
	let pendingTurn = false;
	for (const match of text.matchAll(/<text\s+start="([\d.]+)"(?:\s+dur="([\d.]+)")?[^>]*>([\s\S]*?)<\/text>/g)) {
		const built = cueOf(parseFloat(match[1]!), match[2] ? parseFloat(match[2]) : 0, match[3]!, undefined, pendingTurn);
		pendingTurn = built.trailingTurn;
		if (built.cue) cues.push(built.cue);
	}
	if (cues.length) return cues;
	pendingTurn = false;
	for (const match of text.matchAll(/<p\s+t="(\d+)"(?:\s+d="(\d+)")?[^>]*>([\s\S]*?)<\/p>/g)) {
		const built = cueOf(
			parseInt(match[1]!, 10) / 1000,
			match[2] ? parseInt(match[2], 10) / 1000 : 0,
			match[3]!,
			undefined,
			pendingTurn,
		);
		pendingTurn = built.trailingTurn;
		if (built.cue) cues.push(built.cue);
	}
	return cues;
}

const VTT_VOICE_TAG_RE = /<v(?:\.[^>\s]+)*\s+([^>]+)>/gi;
const DIALOGUE_DASH_LINE_RE = /^\s*[-–—]\s+/;

export function parseVtt(text: string): CaptionCue[] {
	const cues: CaptionCue[] = [];
	const parseTimestamp = (rawTime: string) => {
		const parts = rawTime.trim().split(":").map(Number);
		if (parts.some((numberPart) => !Number.isFinite(numberPart))) return NaN;
		return parts.length === 3
			? parts[0]! * 3600 + parts[1]! * 60 + parts[2]!
			: parts.length === 2
				? parts[0]! * 60 + parts[1]!
				: NaN;
	};
	const blocks = text.replace(/\r/g, "").split(/\n\n+/);
	let pendingTurn = false;
	let lastVoice: string | null = null;
	for (const block of blocks) {
		const lines = block.split("\n");
		const arrowLineIndex = lines.findIndex((line) => line.includes("-->"));
		if (arrowLineIndex < 0) continue;
		const [startRaw, endRaw] = lines[arrowLineIndex]!.split("-->");
		const start = parseTimestamp(startRaw!);
		const end = parseTimestamp(endRaw!.trim().split(/\s+/)[0]!);
		if (!Number.isFinite(start) || !Number.isFinite(end)) continue;
		const bodyLines = lines
			.slice(arrowLineIndex + 1)
			.join("\n")
			.replace(/(\p{L})-\s*\n\s*(\p{Ll})/gu, "$1$2")
			.split("\n")
			.map((line) => line.trim())
			.filter(Boolean);
		const dialogueLineCount = bodyLines.filter((line) => DIALOGUE_DASH_LINE_RE.test(line)).length;
		const normalizedLines = bodyLines.map((line) =>
			dialogueLineCount > 0 && DIALOGUE_DASH_LINE_RE.test(line) ? line.replace(DIALOGUE_DASH_LINE_RE, ">> ") : line,
		);
		let rawBody = normalizedLines.join(" ");
		rawBody = rawBody.replace(VTT_VOICE_TAG_RE, (_full, voiceName: string) => {
			const speaker = voiceName.trim().toLowerCase();
			const changed = lastVoice !== null && lastVoice !== speaker;
			lastVoice = speaker;
			return changed ? " >> " : "";
		});
		const built = cueOf(start, Math.max(0, end - start), rawBody, undefined, pendingTurn);
		pendingTurn = built.trailingTurn;
		if (built.cue) cues.push(built.cue);
	}
	return cues;
}

/** Whichever format the text is in. */
export function parseCaptions(text: string): CaptionCue[] {
	const t = text.trim();
	if (!t) return [];
	if (t.startsWith("{")) return parseJson3(t);
	if (t.startsWith("WEBVTT")) return parseVtt(t);
	if (t.startsWith("<")) return parseTimedTextXml(t);
	return [];
}

// ─── Cutting the captions into lines ────────────────────────────────────────

/** A line is at most this many characters, about what one subtitle row
 *  holds; a sentence that ends within SEGMENT_SLACK_CHARS more finishes on
 *  the line instead of leaving its last words alone on the next. */
const SEGMENT_MAX_CHARS = 84;
const SEGMENT_SLACK_CHARS = 16;
/** And at most this many words or seconds: what the ear can hold while
 *  parsing (working-memory span for L2 speech is short; the Listen task's
 *  sentences stop at twelve words). */
export const SEGMENT_MAX_WORDS = 16;
const SEGMENT_MAX_SEC = 8;
const SEGMENT_SLACK_SEC = 1.5;
/** A line shorter than this is joined to the next unless a silence follows. */
const SEGMENT_MIN_WORDS = 3;
/** A pause this long between two words ends a line that is not too short. */
const SEGMENT_PAUSE_SEC = 0.9;
/** Silence longer than this ends a line whatever it holds. */
const SEGMENT_GAP_SEC = 1.6;
/** A comma ends a line once the line is this full. */
const SEGMENT_CLAUSE_SHARE = 0.6;
/** A cut at the length limit goes where a comma or a pause scores this much. */
const SEGMENT_CUT_SCORE = 0.3;
/** Roughly how long a character takes to say (conversational speech runs
 *  12 to 15 characters a second), for telling a pause from a long word when
 *  the track gives only when each word starts. */
const SEC_PER_CHAR = 0.07;
/** Videos longer than this are refused: the translation alone would be
 *  thousands of lines, and an hour of input is not one session. */
export const MAX_VIDEO_SEC = 90 * 60;
/** About what MAX_VIDEO_SEC of speech makes (a line runs 4–5 s). */
export const MAX_SEGMENTS = 1100;

const wordsOf = (s: string) => s.split(/\s+/).filter(Boolean);

const OUTER_PUNCT_RE = /^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu;
const HAS_ALNUM_RE = /[\p{L}\p{N}]/u;

const normalizeOverlapWord = (word: string) => {
	const lower = word.toLowerCase();
	const stripped = lower.replace(OUTER_PUNCT_RE, "");
	return stripped || lower;
};

function overlapWordCount(prevNorm: readonly string[], nextNorm: readonly string[]): number {
	if (!prevNorm.length || !nextNorm.length) return 0;
	if (nextNorm.length <= prevNorm.length) {
		const tailStart = prevNorm.length - nextNorm.length;
		let exactTail = true;
		for (let index = 0; index < nextNorm.length; index += 1) {
			if (prevNorm[tailStart + index] !== nextNorm[index]) {
				exactTail = false;
				break;
			}
		}
		if (exactTail) return nextNorm.length;
	}
	const maxOverlap = Math.min(prevNorm.length, nextNorm.length);
	for (let span = maxOverlap; span > 0; span -= 1) {
		let matches = true;
		const offset = prevNorm.length - span;
		for (let index = 0; index < span; index += 1) {
			if (prevNorm[offset + index] !== nextNorm[index]) {
				matches = false;
				break;
			}
		}
		if (matches) return span;
	}
	return 0;
}

export function stripOverlap(prev: string, next: string): string {
	const prevWords = wordsOf(prev);
	const nextWords = wordsOf(next);
	if (!prevWords.length || !nextWords.length) return next;
	if (next === prev || prev.endsWith(next)) return "";
	const overlap = overlapWordCount(prevWords.map(normalizeOverlapWord), nextWords.map(normalizeOverlapWord));
	return overlap >= nextWords.length ? "" : overlap > 0 ? nextWords.slice(overlap).join(" ") : next;
}

const PUNCTUATED_SHARE = 0.2;

const SENTENCE_END = /[.!?…]["'»”’)]*$/;
const CLAUSE_END = /[,;:]["'»”’)]*$/;
const DASH = /^[–—-]$/;

const ALWAYS_NON_TERMINAL_ABBREVS = new Set([
	"napr",
	"tzv",
	"resp",
	"pribl",
	"cca",
	"str",
	"obr",
	"tab",
	"čís",
	"tel",
	"ul",
	"nám",
	"prof",
	"doc",
	"dr",
	"ing",
	"mgr",
	"bc",
	"mudr",
	"judr",
	"phdr",
	"rndr",
	"sv",
	"č",
	"p",
	"t",
	"т",
	"г",
	"гг",
	"ул",
	"кв",
	"см",
	"ср",
	"напр",
	"стр",
	"рис",
	"табл",
	"им",
	"проф",
	"акад",
	"nt",
	"vt",
	"lk",
	"nr",
	"kl",
	"hr",
	"pr",
	"mr",
	"mrs",
	"ms",
	"vs",
	"no",
	"fig",
	"vol",
	"e.g",
	"i.e",
]);

const CONTINUING_ABBREVS = new Set([
	"atď",
	"st",
	"stor",
	"tis",
	"mil",
	"mld",
	"hod",
	"min",
	"sek",
	"rok",
	"r",
	"j",
	"o",
	"s",
	"е",
	"д",
	"п",
	"в",
	"вв",
	"др",
	"пр",
	"руб",
	"коп",
	"тыс",
	"млн",
	"млрд",
	"мин",
	"сек",
	"ч",
	"н",
	"э",
	"jne",
	"jm",
	"jpt",
	"u",
	"sh",
	"vm",
	"a",
	"saj",
	"kr",
	"etc",
]);

const ROLLING_WINDOW_WORDS = 24;

type TimedWord = {
	w: string;
	start: number;
	end: number;
	gap: number;
	cueEnd: boolean;
	turn: boolean;
};

interface ActiveCue {
	start: number;
	dur: number;
	words: string[];
	dropped: number;
	total: number;
	own?: number[];
	turns: Set<number>;
}

function timedWords(sorted: readonly CaptionCue[]): TimedWord[] {
	const active: ActiveCue[] = [];
	const recentNorm: string[] = [];
	let pendingTurn = false;
	for (let index = 0; index < sorted.length; index += 1) {
		const cue = sorted[index]!;
		const hasTurnArrows = cue.text.includes(">>");
		const hasMarkup = HAS_CAPTION_MARKUP_RE.test(cue.text);
		const said =
			hasTurnArrows || hasMarkup ? withTurns(cue.text) : { text: cue.text.trim(), turns: [], trailingTurn: false };
		const whole = said.text;
		if (!whole || !HAS_ALNUM_RE.test(whole)) {
			if (said.trailingTurn) pendingTurn = true;
			continue;
		}
		const wholeWords = wordsOf(whole);
		const wholeNorm = wholeWords.map(normalizeOverlapWord);
		const overlap = overlapWordCount(recentNorm, wholeNorm);
		const turns = new Set([...(cue.turns ?? []), ...said.turns]);
		if (pendingTurn) {
			turns.add(0);
			pendingTurn = false;
		}
		if (said.trailingTurn) pendingTurn = true;
		if (overlap >= wholeWords.length) {
			for (const normWord of wholeNorm) recentNorm.push(normWord);
			if (recentNorm.length > ROLLING_WINDOW_WORDS) recentNorm.splice(0, recentNorm.length - ROLLING_WINDOW_WORDS);
			continue;
		}
		const keptWords = overlap > 0 ? wholeWords.slice(overlap) : wholeWords;
		const dropped = overlap;
		const own = cue.at && cue.at.length === wholeWords.length ? cue.at : undefined;
		active.push({
			start: cue.start,
			dur: Math.max(0, cue.dur),
			words: keptWords,
			dropped,
			total: wholeWords.length,
			own,
			turns,
		});
		for (let wordIndex = dropped; wordIndex < wholeNorm.length; wordIndex += 1) {
			recentNorm.push(wholeNorm[wordIndex]!);
		}
		if (recentNorm.length > ROLLING_WINDOW_WORDS) recentNorm.splice(0, recentNorm.length - ROLLING_WINDOW_WORDS);
	}

	const words: TimedWord[] = [];
	const heard: number[] = [];
	for (let index = 0; index < active.length; index += 1) {
		const cue = active[index]!;
		const starts = cue.words.map((_, wordIndex) =>
			cue.own ? cue.own[cue.dropped + wordIndex]! : cue.start + (cue.dur * (cue.dropped + wordIndex)) / cue.total,
		);
		const nextCue = active[index + 1];
		const nextStart = nextCue
			? nextCue.own
				? nextCue.own[nextCue.dropped]!
				: nextCue.start + (nextCue.dur * nextCue.dropped) / nextCue.total
			: undefined;
		const cueEnd = cue.start + cue.dur;
		const last = nextStart !== undefined && cueEnd > nextStart ? Math.max(starts.at(-1)! + 0.4, nextStart) : cueEnd;
		for (let wordIndex = 0; wordIndex < cue.words.length; wordIndex += 1) {
			const word = cue.words[wordIndex]!;
			const inCue = wordIndex + 1 < cue.words.length;
			const end = inCue ? starts[wordIndex + 1]! : last;
			words.push({
				w: word,
				start: starts[wordIndex]!,
				end,
				gap: 0,
				cueEnd: !inCue,
				turn: cue.turns.has(cue.dropped + wordIndex),
			});
			heard.push(inCue && cue.own ? Math.min(end, starts[wordIndex]! + word.length * SEC_PER_CHAR) : end);
		}
	}
	for (let index = 0; index + 1 < words.length; index += 1) {
		words[index]!.gap = Math.max(0, words[index + 1]!.start - heard[index]!);
	}
	if (words.length) words.at(-1)!.gap = Infinity;
	return words;
}

export function segmentCues(
	cues: readonly CaptionCue[],
	opts: { maxWords?: number; maxSec?: number; minWords?: number; gapSec?: number; maxChars?: number } = {},
): Array<{ start: number; end: number; sk: string }> {
	const maxWords = opts.maxWords ?? SEGMENT_MAX_WORDS;
	const maxSec = opts.maxSec ?? SEGMENT_MAX_SEC;
	const minWords = opts.minWords ?? SEGMENT_MIN_WORDS;
	const gapSec = opts.gapSec ?? SEGMENT_GAP_SEC;
	const maxChars = opts.maxChars ?? SEGMENT_MAX_CHARS;
	const sorted = [...cues].filter((cue) => cue.text.trim()).sort((left, right) => left.start - right.start);
	const punctuated =
		sorted.length > 0 &&
		sorted.filter((cue) => /[.!?…]["»”)]?\s*$/.test(cue.text)).length / sorted.length >= PUNCTUATED_SHARE;
	const words = timedWords(sorted);
	if (!words.length) return [];

	const charPrefix = new Int32Array(words.length + 1);
	for (let index = 0; index < words.length; index += 1) {
		charPrefix[index + 1] = charPrefix[index]! + words[index]!.w.length + 1;
	}
	const charsOf = (from: number, to: number) => charPrefix[to + 1]! - charPrefix[from]! - 1;

	const endsSentence = (index: number): boolean => {
		const word = words[index]!.w;
		if (!SENTENCE_END.test(word)) return false;
		const stripped = word.replace(/["'»”’)]*$/, "");
		if (!stripped.endsWith(".") || stripped.endsWith("..")) return true;
		const nextWord = words[index + 1];
		if (!nextWord || nextWord.turn) return true;
		const core = stripped.slice(0, -1).toLowerCase();
		if (ALWAYS_NON_TERMINAL_ABBREVS.has(core)) return false;
		const nextFirst = nextWord.w.replace(/^["'«„“(]+/, "").charAt(0);
		const nextStartsLower =
			!!nextFirst && nextFirst === nextFirst.toLowerCase() && nextFirst !== nextFirst.toUpperCase();
		if (CONTINUING_ABBREVS.has(core)) return !nextStartsLower;
		if (/^\d+$/.test(core)) return !nextStartsLower;
		if (/^\p{L}$/u.test(core)) {
			const nextIsInitial = /^\p{L}\.$/u.test(nextWord.w);
			if (nextStartsLower || nextIsInitial) return false;
		}
		return true;
	};
	const endsClause = (index: number) => CLAUSE_END.test(words[index]!.w) || DASH.test(words[index + 1]?.w ?? "");
	const sentenceEndWithin = (from: number, startIndex: number) => {
		for (let endIndex = startIndex; endIndex < words.length && endIndex - from < maxWords; endIndex += 1) {
			if (charsOf(from, endIndex) > maxChars + SEGMENT_SLACK_CHARS) return -1;
			if (words[endIndex]!.end - words[from]!.start > maxSec + SEGMENT_SLACK_SEC) return -1;
			if (endsSentence(endIndex)) return endIndex;
			if (words[endIndex]!.gap >= SEGMENT_PAUSE_SEC || words[endIndex + 1]?.turn) return -1;
		}
		return -1;
	};
	const bestCut = (from: number, endIndex: number) => {
		let best = endIndex;
		let bestScore = SEGMENT_CUT_SCORE;
		const first = Math.max(from + minWords - 1, from + Math.floor((endIndex - from) / 2));
		for (let candidate = first; candidate <= endIndex; candidate += 1) {
			const word = words[candidate]!;
			const score = (endsClause(candidate) ? 1 : 0) + Math.min(word.gap, 1) + (!punctuated && word.cueEnd ? 0.5 : 0);
			if (score >= bestScore) {
				best = candidate;
				bestScore = score;
			}
		}
		if (best === endIndex && endsSentence(endIndex + 1) && endIndex - from >= minWords) return endIndex - 1;
		return best;
	};

	const lastWords: number[] = [];
	let from = 0;
	let runTo = -1;
	for (let index = 0; index + 1 < words.length; index += 1) {
		const word = words[index]!;
		const count = index - from + 1;
		const closes =
			word.gap > gapSec ||
			words[index + 1]!.turn ||
			(count >= Math.min(minWords, 2) && endsSentence(index)) ||
			(count >= minWords && word.gap >= SEGMENT_PAUSE_SEC && !endsSentence(index + 1)) ||
			(endsClause(index) &&
				charsOf(from, index) >= maxChars * SEGMENT_CLAUSE_SHARE &&
				sentenceEndWithin(from, index + 1) < 0) ||
			(!punctuated && word.cueEnd && count >= minWords);
		if (closes) {
			lastWords.push(index);
			from = index + 1;
			runTo = -1;
			continue;
		}
		const next = words[index + 1]!;
		const over = charsOf(from, index + 1) > maxChars || count + 1 > maxWords || next.end - words[from]!.start > maxSec;
		if (!over || index < runTo) continue;
		runTo = sentenceEndWithin(from, index + 1);
		if (runTo >= 0) continue;
		const cut = bestCut(from, index);
		lastWords.push(cut);
		from = cut + 1;
		index = cut;
		runTo = -1;
	}
	lastWords.push(words.length - 1);

	let ranges = lastWords.map((to, rangeIndex) => ({ from: rangeIndex ? lastWords[rangeIndex - 1]! + 1 : 0, to }));
	const fits = (startIndex: number, endIndex: number) =>
		charsOf(startIndex, endIndex) <= maxChars + SEGMENT_SLACK_CHARS && endIndex - startIndex < maxWords;
	for (let rangeIndex = 0; rangeIndex < ranges.length && ranges.length > 1; rangeIndex += 1) {
		const range = ranges[rangeIndex]!;
		if (range.to !== range.from) continue;
		const prev = ranges[rangeIndex - 1];
		const next = ranges[rangeIndex + 1];
		const canJoinBack = !!prev && !words[range.from]!.turn && !endsSentence(prev.to) && words[prev.to]!.gap <= gapSec;
		const canJoinFwd = !!next && !words[next.from]!.turn && !endsSentence(range.to) && words[range.to]!.gap <= gapSec;
		const back = canJoinBack && fits(prev.from, range.to) ? words[prev.to]!.gap : Infinity;
		const fwd = canJoinFwd && fits(range.from, next.to) ? words[range.to]!.gap : Infinity;
		if (back !== Infinity || fwd !== Infinity) {
			if (back <= fwd) prev!.to = range.to;
			else next!.from = range.from;
			ranges = ranges.filter((candidate) => candidate !== range);
			rangeIndex -= 1;
			continue;
		}
		if (canJoinBack && prev.to - prev.from >= minWords) {
			prev.to -= 1;
			range.from -= 1;
		} else if (canJoinFwd && next.to - next.from >= minWords) {
			range.to += 1;
			next.from += 1;
		}
	}

	const out = ranges.map(({ from: startIndex, to: endIndex }) => {
		const start = words[startIndex]!.start;
		return {
			start: round(start),
			end: round(Math.max(words[endIndex]!.end, start + 0.4)),
			sk: words
				.slice(startIndex, endIndex + 1)
				.map((entry) => entry.w)
				.join(" "),
		};
	});
	for (let index = 1; index < out.length; index += 1) {
		const prev = out[index - 1]!;
		const current = out[index]!;
		if (current.start < prev.end) current.start = prev.end;
		if (current.end <= current.start)
			current.end = round(current.start + Math.max(0.4, wordsOf(current.sk).length * 0.35));
	}
	return out;
}

const round = (n: number) => Math.round(n * 100) / 100;

// ─── Coverage, pre-teaching ─────────────────────────────────────────────────

/** How many unknown words to teach before the video. */
export const PRE_TEACH_MAX = 8;

/** Share of word tokens the learner is expected to know. Grammar words
 *  and names are known (glossSentence never marks them fresh). */
/** Bump when what `coverage` means changes, so kept videos are measured again.
 *  2: known is what the learner studied; `expected` is the level's credit. */
export const MEASURE_VERSION = 2;

export function videoCoverage(segments: readonly { tokens: readonly StoryToken[] }[]): number {
	let totalWords = 0;
	let knownWordsCount = 0;
	for (const segment of segments) {
		for (const token of segment.tokens) {
			if (!token.word) continue;
			totalWords += 1;
			if (!token.fresh && !token.assumed) knownWordsCount += 1;
		}
	}
	return totalWords === 0 ? 1 : knownWordsCount / totalWords;
}

export function videoExpected(segments: readonly { tokens: readonly StoryToken[] }[]): number {
	let totalWords = 0;
	let expectedWordsCount = 0;
	for (const segment of segments) {
		for (const token of segment.tokens) {
			if (!token.word) continue;
			totalWords += 1;
			if (!token.fresh) expectedWordsCount += 1;
		}
	}
	return totalWords === 0 ? 1 : expectedWordsCount / totalWords;
}

/** The unknown words worth meeting before the video: the ones that recur
 *  (every meeting then counts), then the commonest. Only dictionary words
 *  with a gloss; one entry per word. */
export function pickPreTeach(
	segments: readonly VideoSegment[],
	max = PRE_TEACH_MAX,
	rankOf: (slug: string) => number | undefined = () => undefined,
): PreTeachWord[] {
	const seen = new Map<string, PreTeachWord & { score: number }>();
	segments.forEach((s) => {
		for (const t of s.tokens) {
			if (!t.word || !(t.fresh || t.assumed) || !t.slug || !t.gloss || !t.lemma) continue;
			const hit = seen.get(t.slug);
			if (hit) {
				hit.count++;
				continue;
			}
			const rank = rankOf(t.slug);
			seen.set(t.slug, {
				lemma: t.lemma,
				gloss: t.gloss,
				slug: t.slug,
				count: 1,
				...(rank !== undefined ? { rank } : {}),
				...(t.cat ? { cat: t.cat } : {}),
				at: s.i,
				example: s.sk,
				score: 0,
			});
		}
	});
	const ranked = [...seen.values()];
	for (const w of ranked) w.score = w.count * 2 + (w.rank !== undefined ? Math.max(0, 3000 - w.rank) / 3000 : 0);
	ranked.sort((a, b) => b.score - a.score || a.at - b.at);
	return ranked.slice(0, max).map(({ score: _score, ...w }) => w);
}

/** What the coverage means for the ear, in one word and one line. */
export function coverageBand(coverage: number): {
	band: "comfortable" | "stretch" | "hard" | "too-hard";
	title: string;
	line: string;
} {
	const pct = Math.round(coverage * 100);
	if (coverage >= LISTEN_FLOOR)
		return {
			band: "comfortable",
			title: "Comfortable",
			line: `You know ${pct} of every 100 words — the range where listening works on its own.`,
		};
	if (coverage >= 0.88)
		return {
			band: "stretch",
			title: "Within reach",
			line: `${pct} of every 100 words known. Below ${Math.round(LISTEN_FLOOR * 100)} you work out the words more than follow them; learning the new words first and watching line by line close the gap.`,
		};
	if (coverage >= 0.8)
		return {
			band: "hard",
			title: "Hard",
			line: `${pct} of every 100 words known. Expect to lean on the text: get ready first, then watch it line by line.`,
		};
	return {
		band: "too-hard",
		title: "Too hard for now",
		line: `Only ${pct} of every 100 words known. It will be noise at the moment: get ready first, keep it for later, or watch with both subtitles on.`,
	};
}

// ─── XP, the listening-speed summary ────────────────────────────────────────

/** A first watching earns a point a line; every line got on the first
 *  listen two more, after help one more; each question right five. A
 *  rewatch earns the lines' bonuses and the questions only. */
export function watchXp(
	segments: number,
	gotFirst: number,
	gotAfter: number,
	correct: number,
	rewatch: boolean,
): number {
	return (rewatch ? 0 : Math.min(60, segments)) + gotFirst * 2 + gotAfter + correct * 5;
}

/** Minutes the daily plan books for a video: its length plus a third for
 *  replays and the check, within reason. */
export function watchMinutes(durationSec: number): number {
	return Math.max(3, Math.min(20, Math.ceil((durationSec * 1.35) / 60) + 1));
}

interface ListeningSpeed {
	/** Words per minute of speech in the lines got on the first listen. */
	wpmFirst: number | null;
	/** Words per minute over every line played. */
	wpmAll: number;
	/** Lines got first time over lines judged. */
	shareFirst: number;
}

export function listeningSpeed(stats: readonly SegmentStat[]): ListeningSpeed {
	const judged = stats.filter((s) => s.sec > 0 && s.words > 0);
	const first = judged.filter((s) => s.got === "first");
	const wpm = (list: readonly SegmentStat[]) => {
		const sec = list.reduce((n, s) => n + s.sec, 0);
		return sec > 0 ? Math.round((list.reduce((n, s) => n + s.words, 0) / sec) * 60) : 0;
	};
	return {
		wpmFirst: first.length ? wpm(first) : null,
		wpmAll: wpm(judged),
		shareFirst: judged.length ? first.length / judged.length : 0,
	};
}

// ─── The model's answers ────────────────────────────────────────────────────

/** The translations the model was asked for: a JSON object {"t": [...]}
 *  (or a bare array) with exactly one English line per Slovak line. */
export function parseTranslations(text: string, count: number): string[] {
	const start = Math.min(...[text.indexOf("{"), text.indexOf("[")].filter((i) => i >= 0));
	if (!Number.isFinite(start)) throw new Error("no JSON in the model's answer");
	const end = Math.max(text.lastIndexOf("}"), text.lastIndexOf("]"));
	let raw: unknown;
	try {
		raw = JSON.parse(text.slice(start, end + 1));
	} catch (err) {
		throw new Error(`the model's JSON does not parse: ${err instanceof Error ? err.message : String(err)}`);
	}
	const list = Array.isArray(raw) ? raw : (raw as { t?: unknown })?.t;
	if (!Array.isArray(list)) throw new Error("the model's answer has no list of translations");
	const out = list.map((v) =>
		typeof v === "string"
			? v.trim()
			: typeof v === "object" && v && typeof (v as { en?: unknown }).en === "string"
				? (v as { en: string }).en.trim()
				: "",
	);
	if (out.length !== count) throw new Error(`the model returned ${out.length} translations for ${count} lines`);
	return out;
}

/** "ep" ids are the stories'; a video is keyed by its YouTube id. */
export function isVideoId(id: string): boolean {
	return VIDEO_ID.test(id) || SPOTIFY_ID.test(id) || TIKTOK_ID.test(id);
}

export function formatClock(sec: number): string {
	const s = Math.max(0, Math.floor(sec));
	const h = Math.floor(s / 3600);
	const m = Math.floor((s % 3600) / 60);
	const r = s % 60;
	return h ? `${h}:${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}` : `${m}:${String(r).padStart(2, "0")}`;
}
