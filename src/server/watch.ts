/**
 * Watch service (2026-10-28) — behind /watch and /api/watch.
 * Turns a pasted YouTube link into a guided video: the Slovak caption
 * track is fetched (YouTube's own, through the player API or the watch
 * page; yt-dlp when the app cannot; a Deepgram transcription of the
 * audio only when the video has no captions and the learner asks), cut
 * into lines the ear can hold, translated once on the cheap model slot,
 * glossed against the lexicon with the same known-words estimate the
 * Read and Listen tasks use, given comprehension questions at the
 * learner's level, and kept on disk (src/store/videos.ts). A finished
 * watching is recorded: the lines got on the first listen, replays and
 * slow-downs, the check, the words tapped and queued, XP and minutes.
 *
 * The video itself is never downloaded or stored: it plays in YouTube's
 * embedded player, where YouTube's terms allow it.
 */

import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { activeProfile, curriculumFile, PATHS, shownProfiles } from "../../config.ts";
import { fastLower, loadLexicon, type Lexicon } from "../agent/lexicon.ts";
import type { PiEngine } from "../agent/models.ts";
import type { Usage } from "@earendil-works/pi-ai";
import { processWide } from "../core/process-wide.ts";
import { captionLanguageName, foldDiacritics, type LanguageInfo } from "../core/language.ts";
import {
	FRAGMENT_PICK_MAX_SEC,
	FRAGMENT_PICK_MIN_SEC,
	FRAGMENT_SOURCE_MAX_SEC,
	type FragmentRange,
} from "../core/fragments.ts";
import { languageName, translationLanguage, type Lang } from "../core/onboarding.ts";
import { activeLanguage, profileLanguage } from "./active-language.ts";
import {
	grammarWord,
	QUESTION_PLAN,
	questionsFrom,
	tokenize,
	type StoryQuestion,
	type StoryRecord,
	type StoryToken,
	type StoryUsage,
} from "../core/reading.ts";
import { addMinutes, sessionMs } from "../core/active-time.ts";
import { dayKey, type LexiconEntry } from "../core/review.ts";
import type { TranscriptionEngineId } from "../core/settings.ts";
import {
	foreignCaptions,
	isSpotifyId,
	isTikTokId,
	isYouTubeCaptionUrl,
	MAX_SEGMENTS,
	MAX_VIDEO_SEC,
	MEASURE_VERSION,
	parseCaptions,
	parseTranslations,
	parseVideoUrl,
	PREPARE_STAGE_LINE,
	tikTokHandleIn,
	pickPreTeach,
	segmentCues,
	cuesToJson3,
	videoUrl,
	watchXp,
	type CaptionCue,
	type PrepareStage,
	type SegmentStat,
	type VideoLibraryEntry,
	type VideoRecord,
	type VideoSegment,
	type VideoSourceInfo,
	type WatchLogEntry,
	type WatchMode,
	type WatchState,
} from "../core/watch.ts";
import {
	parseVerdict,
	SENTENCE_MAX_CHARS,
	SENTENCE_XP,
	sentenceProblems,
	type SentenceCheckEntry,
} from "../core/watch-sentences.ts";
import { missedWatchReps } from "../core/watch-reps.ts";
import { ensureReadmes } from "../store/corpus.ts";
import { discoverStore } from "../store/discover.ts";
import { progressStore } from "../store/progress.ts";
import { settingsStore } from "../store/settings.ts";
import { recordVoiceUsage } from "./voice-usage.ts";
import { storyStore } from "../store/stories.ts";
import { targetLadderStore } from "../store/target-ladders.ts";
import { videoStore } from "../store/videos.ts";
import { knownWordStore } from "../store/known-words.ts";
import { watchRepStore } from "../store/watch-reps.ts";
import { keyValue, redactSecrets } from "./keys.ts";
import { progressSummary, type ProgressSummary } from "./lesson.ts";
import { completeLadderRung } from "./target-ladder.ts";
import { LADDER_COVERAGE_FLOOR } from "../core/target-ladder.ts";
import { coverageKind } from "../core/watch.ts";
import { commonness, knownWords, questionLine, resolveWord, STORY_NAMES, type KnownWords } from "./reading.ts";
import { hasStoryModel, loadStoryEngine } from "./story-engine.ts";
import { enqueueWords } from "./review.ts";
import { describeModelError, rethrowModelError } from "./model-error.ts";
import { failTask, finishTask, startTask, updateTask } from "./tasks.ts";

const run = promisify(execFile);
const code = () => activeLanguage().code;
/** The caption languages taken, the learner's own first. */
const captionLangs = (): string[] => [code(), ...(activeLanguage().captionFallbacks ?? []).map((f) => f.code)];
const UA =
	"Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36";
const ANDROID_VERSION = "20.10.38";

// ─── Captions from YouTube ──────────────────────────────────────────────────

interface CaptionTrack {
	baseUrl: string;
	languageCode: string;
	name?: string;
	/** "asr" for YouTube's automatic captions. */
	kind?: string;
}

interface VideoMeta {
	id: string;
	title: string;
	channel?: string;
	channelId?: string;
	/** The start of the uploader's description. */
	description?: string;
	/** A live stream or premiere, now or upcoming. */
	live?: boolean;
	durationSec: number;
	tracks: CaptionTrack[];
	via: "watch-page" | "innertube";
}

/** The JSON object that starts right after `marker` in a script: braces
 *  matched with strings respected, so a watch page's player response is
 *  read whole. */
export function extractJsonAfter(html: string, marker: RegExp): unknown {
	const m = marker.exec(html);
	if (!m) return null;
	let i = m.index + m[0].length;
	while (i < html.length && /\s/.test(html[i]!)) i++;
	if (html[i] !== "{") return null;
	let depth = 0;
	let inString = false;
	let escaped = false;
	for (let j = i; j < html.length; j++) {
		const ch = html[j]!;
		if (inString) {
			if (escaped) escaped = false;
			else if (ch === "\\") escaped = true;
			else if (ch === '"') inString = false;
			continue;
		}
		if (ch === '"') inString = true;
		else if (ch === "{") depth++;
		else if (ch === "}") {
			depth--;
			if (depth === 0) {
				try {
					return JSON.parse(html.slice(i, j + 1));
				} catch {
					return null;
				}
			}
		}
	}
	return null;
}

function metaOf(player: unknown, id: string, via: VideoMeta["via"]): VideoMeta | null {
	const p = player as {
		videoDetails?: {
			videoId?: string;
			title?: string;
			author?: string;
			channelId?: string;
			shortDescription?: string;
			lengthSeconds?: string | number;
			isLive?: boolean;
			isUpcoming?: boolean;
		};
		captions?: {
			playerCaptionsTracklistRenderer?: {
				captionTracks?: Array<{
					baseUrl?: string;
					languageCode?: string;
					kind?: string;
					name?: { simpleText?: string; runs?: Array<{ text?: string }> };
				}>;
			};
		};
		playabilityStatus?: { status?: string; reason?: string };
	} | null;
	if (!p || typeof p !== "object") return null;
	const status = p.playabilityStatus?.status;
	if (status && status !== "OK" && !p.videoDetails?.title)
		throw new Error(
			p.playabilityStatus?.reason
				? `YouTube says: ${p.playabilityStatus.reason}`
				: `YouTube will not serve this video (${status})`,
		);
	const d = p.videoDetails ?? {};
	const tracks: CaptionTrack[] = (p.captions?.playerCaptionsTracklistRenderer?.captionTracks ?? [])
		.filter(
			(
				t,
			): t is {
				baseUrl: string;
				languageCode: string;
				kind?: string;
				name?: { simpleText?: string; runs?: Array<{ text?: string }> };
			} => typeof t.baseUrl === "string" && typeof t.languageCode === "string",
		)
		.map((t) => ({
			baseUrl: t.baseUrl,
			languageCode: t.languageCode,
			...(t.kind ? { kind: t.kind } : {}),
			...(t.name?.simpleText || t.name?.runs?.[0]?.text
				? { name: t.name?.simpleText ?? t.name?.runs?.map((r) => r.text ?? "").join("") }
				: {}),
		}));
	return {
		id,
		title: (d.title ?? "").trim() || `YouTube ${id}`,
		...(d.author ? { channel: d.author } : {}),
		...(d.channelId ? { channelId: d.channelId } : {}),
		...(d.shortDescription ? { description: d.shortDescription.slice(0, 600) } : {}),
		...(d.isLive || d.isUpcoming || status === "LIVE_STREAM_OFFLINE" ? { live: true } : {}),
		durationSec: Number(d.lengthSeconds) || 0,
		tracks,
		via,
	};
}

/** The player response through YouTube's own app client: plain JSON, no
 *  page to scrape. */
async function metaFromInnertube(id: string, signal?: AbortSignal): Promise<VideoMeta | null> {
	const res = await fetch("https://www.youtube.com/youtubei/v1/player?prettyPrint=false", {
		method: "POST",
		headers: {
			"content-type": "application/json",
			"user-agent": `com.google.android.youtube/${ANDROID_VERSION} (Linux; U; Android 11) gzip`,
			"x-youtube-client-name": "3",
			"x-youtube-client-version": ANDROID_VERSION,
		},
		body: JSON.stringify({
			context: {
				client: {
					clientName: "ANDROID",
					clientVersion: ANDROID_VERSION,
					androidSdkVersion: 30,
					hl: "en",
					gl: "US",
					utcOffsetMinutes: 0,
				},
			},
			videoId: id,
			contentCheckOk: true,
			racyCheckOk: true,
		}),
		signal,
	});
	if (!res.ok) return null;
	return metaOf(await res.json(), id, "innertube");
}

/** The player response as the watch page embeds it. */
async function metaFromWatchPage(id: string, signal?: AbortSignal): Promise<VideoMeta | null> {
	const res = await fetch(`https://www.youtube.com/watch?v=${id}&hl=en&bpctr=9999999999&has_verified=1`, {
		headers: {
			"user-agent": UA,
			"accept-language": "en-US,en;q=0.9",
			cookie: "CONSENT=YES+cb; SOCS=CAESEwgDEgk0ODE3Nzk3MjQaAmVuIAEaBgiA_LyaBg",
		},
		signal,
	});
	if (!res.ok) return null;
	const html = await res.text();
	return metaOf(extractJsonAfter(html, /ytInitialPlayerResponse\s*=\s*/), id, "watch-page");
}

/** The track to use, in the order of `langs`: for each language a
 *  human-made track first, then YouTube's automatic one. Null when the
 *  video has none in any of them. */
export function pickTrack(
	tracks: readonly CaptionTrack[],
	langs: readonly string[] = captionLangs(),
): CaptionTrack | null {
	for (const lang of langs) {
		const of = (t: CaptionTrack) => t.languageCode.toLowerCase().split("-")[0] === lang;
		const track = tracks.find((t) => of(t) && t.kind !== "asr") ?? tracks.find((t) => of(t));
		if (track) return track;
	}
	return null;
}

/** A video's player data: YouTube's app client first, its watch page when
 *  that lists no captions. Null when neither answers. */
export async function fetchVideoMeta(id: string, signal?: AbortSignal): Promise<VideoMeta | null> {
	let meta: VideoMeta | null = null;
	try {
		meta = await metaFromInnertube(id, signal);
	} catch (err) {
		if (err instanceof Error && err.name === "AbortError") throw err;
	}
	if (meta && meta.tracks.length) return meta;
	try {
		return (await metaFromWatchPage(id, signal)) ?? meta;
	} catch (err) {
		if (err instanceof Error && err.name === "AbortError") throw err;
		return meta;
	}
}

export async function fetchTrack(
	track: CaptionTrack,
	signal?: AbortSignal,
): Promise<{ ext: "json" | "xml"; text: string; cues: CaptionCue[] } | null> {
	if (!isYouTubeCaptionUrl(track.baseUrl)) return null;
	const base = track.baseUrl.replace(/&fmt=[^&]*/g, "");
	for (const [fmt, ext] of [
		["json3", "json"],
		["", "xml"],
	] as const) {
		try {
			const res = await fetch(fmt ? `${base}&fmt=${fmt}` : base, {
				headers: { "user-agent": UA, "accept-language": "en-US,en;q=0.9" },
				signal,
			});
			if (!res.ok) continue;
			const text = await res.text();
			const cues = parseCaptions(text);
			if (cues.length) return { ext, text, cues };
		} catch {
			// next format
		}
	}
	return null;
}

export interface FetchedCaptions {
	meta: { id: string; title: string; channel?: string; channelId?: string; durationSec: number };
	cues: CaptionCue[];
	source: VideoSourceInfo;
	/** The raw track, kept next to the record. */
	raw?: { ext: "json" | "xml" | "vtt"; text: string };
}

function extraPathEntries(): string[] {
	const home = os.homedir();
	return [path.join(home, ".spotdl"), "C:\\Python313", "C:\\Python313\\Scripts"].filter((d) => {
		try {
			return fs.statSync(/*turbopackIgnore: true*/ d).isDirectory();
		} catch {
			return false;
		}
	});
}

function subprocessEnv(): NodeJS.ProcessEnv {
	const extra = extraPathEntries();
	const currentPath = process.env.PATH ?? "";
	return {
		...process.env,
		PATH: [...extra, currentPath].filter(Boolean).join(path.delimiter),
		PYTHONIOENCODING: "utf-8",
		PYTHONUTF8: "1",
	};
}

function pythonPath(): string | null {
	const configured = process.env.PYTHON_PATH?.trim();
	if (configured && fs.existsSync(configured)) return configured;
	const candidates =
		process.platform === "win32" ? ["C:\\Python313\\python.exe", "python.exe", "python"] : ["python3", "python"];
	const searchDirs = [...extraPathEntries(), ...(process.env.PATH ?? "").split(path.delimiter)];
	for (const c of candidates) {
		if (path.isAbsolute(c)) {
			try {
				if (fs.statSync(/*turbopackIgnore: true*/ c).isFile()) return c;
			} catch {
				// continue
			}
			continue;
		}
		for (const dir of searchDirs) {
			if (!dir) continue;
			const file = path.join(/*turbopackIgnore: true*/ dir, c);
			try {
				if (fs.statSync(file).isFile()) return file;
			} catch {
				// continue
			}
		}
	}
	return null;
}

const fasterWhisper = processWide("watch.fasterWhisper", () => ({
	found: null as boolean | null,
	checking: null as Promise<boolean> | null,
}));

function checkFasterWhisper(): Promise<boolean> {
	if (process.env.VITEST) return Promise.resolve(false);
	if (fasterWhisper.found !== null) return Promise.resolve(fasterWhisper.found);
	fasterWhisper.checking ??= (async () => {
		const py = pythonPath();
		const helper = path.resolve(process.cwd(), "scripts", "spotify_helper.py");
		let found = false;
		if (py && fs.existsSync(helper)) {
			try {
				const { stdout } = await run(/*turbopackIgnore: true*/ py, [helper, "check"], {
					encoding: "utf8",
					timeout: 60_000,
					windowsHide: true,
					env: subprocessEnv(),
				});
				found = (JSON.parse(stdout.trim().split("\n").pop() ?? "{}") as { whisper?: boolean }).whisper === true;
			} catch {
				found = false;
			}
		}
		fasterWhisper.found = found;
		return found;
	})();
	return fasterWhisper.checking;
}

const YT_DLP_RECHECK_MS = 30_000;
const ytDlp = processWide("watch.ytDlp", () => ({ path: null as string | null, checkedAt: 0 }));

/** yt-dlp on the PATH (or YTDLP_PATH), when it is. */
function ytDlpPath(now = Date.now()): string | null {
	if (now - ytDlp.checkedAt < YT_DLP_RECHECK_MS) return ytDlp.path;
	ytDlp.path = findYtDlp();
	ytDlp.checkedAt = now;
	return ytDlp.path;
}

function findYtDlp(): string | null {
	const configured = process.env.YTDLP_PATH?.trim();
	if (configured && fs.existsSync(configured)) return configured;
	const exts = process.platform === "win32" ? ["yt-dlp.exe", "yt-dlp"] : ["yt-dlp"];
	for (const dir of (process.env.PATH ?? "").split(path.delimiter)) {
		for (const name of exts) {
			const file = path.join(/*turbopackIgnore: true*/ dir, name);
			try {
				if (fs.statSync(file).isFile()) return file;
			} catch {
				// not here
			}
		}
	}
	return null;
}

const hasTranscriptionKey = () => !!keyValue("DEEPGRAM_API_KEY") || !!keyValue("ELEVENLABS_API_KEY");

async function canTranscribeAudio(): Promise<boolean> {
	if (ytDlpPath() === null) return false;
	return hasTranscriptionKey() || checkFasterWhisper();
}

/** What the Watch page can promise right now, without waiting on Python. */
function canTranscribeAudioNow(): boolean {
	if (ytDlpPath() === null) return false;
	if (hasTranscriptionKey()) return true;
	void checkFasterWhisper();
	return fasterWhisper.found === true;
}

export function warmTranscriptionCheck(): void {
	void canTranscribeAudio();
}

/** The captions through yt-dlp: it keeps up with YouTube's changes better
 *  than any hand-written fetch. Subtitles only; nothing else is written.
 *  The first of `langs` the video has captions in wins. */
async function captionsViaYtDlp(
	id: string,
	langs: readonly string[],
	signal?: AbortSignal,
): Promise<FetchedCaptions | null> {
	const bin = ytDlpPath();
	if (!bin) return null;
	const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), "lanna-captions-"));
	try {
		const subLangs = langs.map((lang) => `${lang},${lang}-orig,${lang}.*`).join(",");
		const { stdout } = await run(
			bin,
			[
				"--skip-download",
				"--write-subs",
				"--write-auto-subs",
				"--sub-langs",
				subLangs,
				"--sub-format",
				"json3/srv3/vtt/best",
				"--no-warnings",
				"--no-playlist",
				"--print-json",
				"-o",
				path.join(dir, "%(id)s.%(ext)s"),
				videoUrl(id),
			],
			{ timeout: 120_000, maxBuffer: 64 * 1024 * 1024, signal, windowsHide: true, env: subprocessEnv() },
		);
		const info = JSON.parse(stdout.trim().split("\n").pop() ?? "{}") as {
			title?: string;
			channel?: string;
			uploader?: string;
			duration?: number;
			subtitles?: Record<string, unknown>;
			automatic_captions?: Record<string, unknown>;
		};
		const files = (await fs.promises.readdir(dir)).filter(
			(file) => file.startsWith(`${id}.`) && /\.(json3|srv3|xml|vtt)$/.test(file),
		);
		for (const lang of langs) {
			const file = files.find(
				(candidate) => candidate.startsWith(`${id}.${lang}.`) || candidate.startsWith(`${id}.${lang}-`),
			);
			if (!file) continue;
			const text = await fs.promises.readFile(path.join(dir, file), "utf-8");
			const cues = parseCaptions(text);
			if (!cues.length) continue;
			const ext = file.endsWith(".json3") ? "json" : file.endsWith(".vtt") ? "vtt" : "xml";
			const manual = Object.keys(info.subtitles ?? {}).some((key) => key.split("-")[0] === lang);
			return {
				meta: {
					id,
					title: info.title?.trim() || `YouTube ${id}`,
					...(info.channel || info.uploader ? { channel: (info.channel ?? info.uploader)! } : {}),
					durationSec: Number(info.duration) || 0,
				},
				cues,
				source: { kind: manual ? "captions" : "auto-captions", trackLang: lang, via: "yt-dlp" },
				raw: { ext, text },
			};
		}
		return null;
	} finally {
		await fs.promises.rm(dir, { recursive: true, force: true });
	}
}

interface Transcript {
	language: string;
	cues: CaptionCue[];
	durationSec: number;
}

async function transcribeFileViaWhisper(
	audioPath: string,
	accepted: readonly string[],
	signal?: AbortSignal,
): Promise<Transcript | null> {
	const py = pythonPath();
	const helper = path.resolve(process.cwd(), "scripts", "spotify_helper.py");
	if (!py || !fs.existsSync(helper)) return null;
	const { stdout } = await run(py, [helper, "transcribe", audioPath, accepted.join(","), "large-v3-turbo"], {
		timeout: 900_000,
		maxBuffer: 64 * 1024 * 1024,
		signal,
		windowsHide: true,
		env: subprocessEnv(),
	});
	const line = stdout.trim().split("\n").pop() ?? "";
	if (!line) return null;
	const parsed = JSON.parse(line) as { language?: string; durationSec?: number; cues?: CaptionCue[] };
	if (!parsed.language) return null;
	return { language: parsed.language, cues: parsed.cues ?? [], durationSec: Number(parsed.durationSec) || 0 };
}

interface ElevenLabsWord {
	text?: string;
	start?: number;
	end?: number;
	type?: string;
	speaker_id?: string;
}

export function groupWordsIntoCues(words: readonly ElevenLabsWord[]): CaptionCue[] {
	const cues: CaptionCue[] = [];
	let curWords: string[] = [];
	let curStart = 0;
	let curEnd = 0;
	let curChars = 0;
	let curAt: number[] = [];
	let curTurns: number[] = [];
	let lastSpeaker: string | undefined;

	const flush = () => {
		const text = curWords.join("").trim();
		if (text) {
			const wordList = text.split(/\s+/).filter(Boolean);
			const at = curAt.length === wordList.length ? curAt : undefined;
			const turns = curTurns.filter((turnIndex) => turnIndex < wordList.length);
			cues.push({
				start: Math.round(curStart * 100) / 100,
				dur: Math.round(Math.max(0.25, curEnd - curStart) * 100) / 100,
				text,
				...(at ? { at } : {}),
				...(turns.length ? { turns } : {}),
			});
		}
		curWords = [];
		curAt = [];
		curTurns = [];
		curChars = 0;
	};

	for (const wordItem of words) {
		const token = wordItem.text ?? "";
		if (!token) continue;
		const startSec = typeof wordItem.start === "number" ? wordItem.start : curEnd;
		const endSec = typeof wordItem.end === "number" ? wordItem.end : startSec;
		const speaker = wordItem.speaker_id?.trim() || undefined;
		const speakerChanged = Boolean(speaker && lastSpeaker && speaker !== lastSpeaker);
		if (curWords.length > 0 && wordItem.type !== "spacing" && (startSec - curEnd > 0.85 || speakerChanged)) {
			flush();
		}
		if (curWords.length === 0) {
			if (wordItem.type === "spacing") continue;
			curStart = startSec;
		}
		if (speakerChanged && !curTurns.includes(curAt.length)) {
			curTurns.push(curAt.length);
		}
		if (speaker && wordItem.type !== "spacing") lastSpeaker = speaker;
		curWords.push(token);
		if (wordItem.type !== "spacing" && token.trim()) curAt.push(Math.round(startSec * 100) / 100);
		curEnd = Math.max(curEnd, endSec);
		curChars += token.length;
		const endsSentence = /[.!?…]["»”)]*$/.test(token.trim());
		if ((endsSentence && curEnd - curStart >= 1.2) || curChars >= 80 || curEnd - curStart >= 7.5) {
			flush();
		}
	}
	flush();
	return cues;
}

async function transcribeFileViaElevenLabs(
	audioPath: string,
	lang: string,
	videoTitle: string | undefined,
	signal?: AbortSignal,
): Promise<Transcript | null> {
	const key = keyValue("ELEVENLABS_API_KEY");
	if (!key) return null;
	const audio = await fs.promises.readFile(audioPath);
	const form = new FormData();
	form.append("model_id", "scribe_v3");
	form.append("language_code", lang);
	form.append("file", new Blob([new Uint8Array(audio)], { type: "audio/mpeg" }), path.basename(audioPath));
	const res = await fetch("https://api.elevenlabs.io/v1/speech-to-text", {
		method: "POST",
		headers: { "xi-api-key": key },
		body: form,
		signal,
	});
	if (!res.ok) {
		throw new Error(`ElevenLabs Scribe v3 answered ${res.status}: ${redactSecrets(await res.text()).slice(0, 200)}`);
	}
	const body = (await res.json()) as { text?: string; words?: ElevenLabsWord[] };
	const words = Array.isArray(body.words) ? body.words : [];
	const cues =
		words.length > 0
			? groupWordsIntoCues(words)
			: body.text?.trim()
				? [{ start: 0, dur: 5, text: body.text.trim() }]
				: [];
	const lastWordEnd = words.reduce((end, word) => Math.max(end, word.end ?? 0), 0);
	recordVoiceUsage({
		service: "elevenlabs-stt",
		feature: "watch",
		model: "scribe_v3",
		seconds: lastWordEnd,
		topic: videoTitle,
	});
	if (!cues.length) return null;
	const last = cues[cues.length - 1]!;
	return { language: lang, cues, durationSec: Math.ceil(last.start + last.dur) };
}

async function transcribeAudioFile(
	audioPath: string,
	accepted: readonly string[],
	videoTitle: string | undefined,
	signal?: AbortSignal,
): Promise<(Transcript & { via: "whisper" | "elevenlabs" | "deepgram" }) | null> {
	const preferred: TranscriptionEngineId | undefined = settingsStore.readSettings()?.agent?.transcription?.engine;
	const errors: string[] = [];
	const cloudLang = accepted[0]!;

	if (preferred === "elevenlabs") {
		const got = await transcribeFileViaElevenLabs(audioPath, cloudLang, videoTitle, signal);
		if (got) return { ...got, via: "elevenlabs" };
		throw new Error(
			keyValue("ELEVENLABS_API_KEY")
				? "ElevenLabs Scribe v3 found no speech in this audio."
				: "ElevenLabs Scribe v3 is selected in Settings → AI models, but no ELEVENLABS_API_KEY is configured in Settings → API keys.",
		);
	}

	if (preferred === "whisper") {
		const got = await transcribeFileViaWhisper(audioPath, accepted, signal);
		if (got) return { ...got, via: "whisper" };
		throw new Error("Whisper (large-v3-turbo) could not transcribe this audio.");
	}

	try {
		const got = await transcribeFileViaWhisper(audioPath, accepted, signal);
		if (got) return { ...got, via: "whisper" };
	} catch (err) {
		errors.push(`whisper: ${err instanceof Error ? err.message : String(err)}`);
	}

	if (keyValue("ELEVENLABS_API_KEY")) {
		try {
			const got = await transcribeFileViaElevenLabs(audioPath, cloudLang, videoTitle, signal);
			if (got) return { ...got, via: "elevenlabs" };
		} catch (err) {
			errors.push(`elevenlabs: ${err instanceof Error ? err.message : String(err)}`);
		}
	}

	const dgKey = keyValue("DEEPGRAM_API_KEY");
	if (dgKey) {
		const audio = await fs.promises.readFile(audioPath);
		const res = await fetch(
			`https://api.deepgram.com/v1/listen?model=nova-3&language=${encodeURIComponent(cloudLang)}&smart_format=true&punctuate=true&utterances=true`,
			{
				method: "POST",
				headers: { authorization: `Token ${dgKey}`, "content-type": "audio/mpeg" },
				body: new Uint8Array(audio),
				signal,
			},
		);
		if (!res.ok) throw new Error(`Deepgram answered ${res.status}: ${redactSecrets(await res.text()).slice(0, 200)}`);
		const body = (await res.json()) as {
			metadata?: { duration?: number };
			results?: { utterances?: Array<{ start: number; end: number; transcript: string; speaker?: number }> };
		};
		const lastUtteranceEnd = (body.results?.utterances ?? []).reduce((end, u) => Math.max(end, u.end), 0);
		recordVoiceUsage({
			service: "deepgram",
			feature: "watch",
			model: "nova-3",
			seconds: body.metadata?.duration ?? lastUtteranceEnd,
			topic: videoTitle,
		});
		let previousSpeaker: number | undefined;
		const cues: CaptionCue[] = [];
		for (const utterance of body.results?.utterances ?? []) {
			const transcript = utterance.transcript?.trim();
			if (!transcript) continue;
			const turn =
				utterance.speaker !== undefined && previousSpeaker !== undefined && utterance.speaker !== previousSpeaker;
			if (utterance.speaker !== undefined) previousSpeaker = utterance.speaker;
			cues.push({
				start: utterance.start,
				dur: Math.max(0, utterance.end - utterance.start),
				text: transcript,
				...(turn ? { turns: [0] } : {}),
			});
		}
		if (cues.length) {
			const last = cues[cues.length - 1]!;
			return { language: cloudLang, cues, via: "deepgram", durationSec: Math.ceil(last.start + last.dur) };
		}
	}

	if (errors.length) throw new Error(errors.join("; "));
	return null;
}

async function captionsForSpotify(
	id: string,
	accepted: readonly string[],
	signal?: AbortSignal,
	onStage?: (s: PrepareStage) => void,
): Promise<FetchedCaptions> {
	const py = pythonPath();
	const helper = path.resolve(process.cwd(), "scripts", "spotify_helper.py");
	if (!py || !fs.existsSync(helper)) {
		throw new Error("Python + spotdl are required to download Spotify tracks.");
	}
	const audioDir = path.join(PATHS.media, "audio");
	await fs.promises.mkdir(audioDir, { recursive: true });
	const mp3Path = path.join(audioDir, `${id}.mp3`);
	const jpgPath = path.join(audioDir, `${id}.jpg`);
	const url = videoUrl(id);

	const { stdout } = await run(py, [helper, "download", url, mp3Path, jpgPath], {
		timeout: 300_000,
		maxBuffer: 32 * 1024 * 1024,
		signal,
		windowsHide: true,
		env: subprocessEnv(),
	});
	const metaLine = stdout.trim().split("\n").pop() ?? "{}";
	const dlMeta = JSON.parse(metaLine) as { title?: string; channel?: string; durationSec?: number };

	onStage?.("transcribing");
	const transcribed = await transcribeAudioFile(mp3Path, accepted, dlMeta.title?.trim(), signal);
	if (!transcribed) throw new Error("Could not transcribe the Spotify track audio.");
	const meta = {
		id,
		title: dlMeta.title?.trim() || `Spotify ${id.slice(3)}`,
		...(dlMeta.channel?.trim() ? { channel: dlMeta.channel.trim() } : {}),
		durationSec: Math.round(dlMeta.durationSec || transcribed.durationSec || 0),
	};
	if (!accepted.includes(transcribed.language)) throw notThisLanguage(transcribed.language, meta);
	if (!transcribed.cues.length) throw new Error("Could not transcribe the Spotify track audio.");
	const cues = transcribed.cues;
	return {
		meta,
		cues,
		source: { kind: "transcription", trackLang: transcribed.language, via: transcribed.via },
		raw: {
			ext: "json",
			text: cuesToJson3(cues),
		},
	};
}

/** A TikTok clip, downloaded by yt-dlp into `media/audio/` (the MP4 for
 *  playback, its cover) and transcribed from its audio: TikTok offers no
 *  caption track yt-dlp can read for most videos. */
async function captionsForTikTok(
	id: string,
	accepted: readonly string[],
	signal?: AbortSignal,
	onStage?: (s: PrepareStage) => void,
	knownHandle?: string,
): Promise<FetchedCaptions> {
	const bin = ytDlpPath();
	if (!bin) throw new Error("yt-dlp is required to download TikTok videos. Install it and put it on the PATH.");
	const audioDir = path.join(PATHS.media, "audio");
	await fs.promises.mkdir(audioDir, { recursive: true });
	const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), "lanna-tiktok-"));
	try {
		const { stdout } = await run(
			bin,
			[
				"-f",
				"b[ext=mp4][vcodec^=avc]/b[ext=mp4]/b",
				"-x",
				"-k",
				"--audio-format",
				"mp3",
				"--audio-quality",
				"6",
				"--write-thumbnail",
				"--convert-thumbnails",
				"jpg",
				"--no-warnings",
				"--no-playlist",
				"--print-json",
				"-o",
				path.join(dir, "clip.%(ext)s"),
				videoUrl(id, knownHandle),
			],
			{ timeout: 300_000, maxBuffer: 64 * 1024 * 1024, signal, windowsHide: true, env: subprocessEnv() },
		);
		const info = JSON.parse(stdout.trim().split("\n").pop() ?? "{}") as {
			title?: string;
			uploader?: string;
			channel?: string;
			duration?: number;
		};
		const files = await fs.promises.readdir(dir);
		const clip = files.find((file) => file.startsWith("clip.") && file.endsWith(".mp4"));
		if (!clip) throw new Error("yt-dlp downloaded no MP4 for this TikTok video.");
		const mp4Path = path.join(audioDir, `${id}.mp4`);
		await fs.promises.copyFile(path.join(dir, clip), mp4Path);
		const cover = files.find((file) => file.endsWith(".jpg"));
		if (cover) await fs.promises.copyFile(path.join(dir, cover), path.join(audioDir, `${id}.jpg`));

		const mp3 = files.find((file) => file.startsWith("clip.") && file.endsWith(".mp3"));
		if (!mp3) throw new Error("yt-dlp could not extract the audio of this TikTok video (it needs ffmpeg).");
		const mp3Path = path.join(dir, mp3);

		onStage?.("transcribing");
		const transcribed = await transcribeAudioFile(mp3Path, accepted, info.title?.trim(), signal);
		if (!transcribed) throw new Error("Could not transcribe the TikTok video's audio.");
		const handle = resolveTikTokChannelHandle(info.uploader, info.channel, knownHandle);
		const meta = {
			id,
			title: info.title?.trim() || `TikTok ${id.slice(3)}`,
			...(handle ? { channel: handle } : {}),
			durationSec: Math.round(Number(info.duration) || transcribed.durationSec || 0),
		};
		if (!accepted.includes(transcribed.language)) throw notThisLanguage(transcribed.language, meta);
		if (!transcribed.cues.length) throw new Error("Could not transcribe the TikTok video's audio.");
		const cues = transcribed.cues;
		return {
			meta,
			cues,
			source: { kind: "transcription", trackLang: transcribed.language, via: transcribed.via },
			raw: {
				ext: "json",
				text: JSON.stringify({
					events: cues.map((cue) => ({
						tStartMs: Math.round(cue.start * 1000),
						dDurationMs: Math.round(cue.dur * 1000),
						segs: [{ utf8: cue.text }],
					})),
				}),
			},
		};
	} finally {
		await fs.promises.rm(dir, { recursive: true, force: true });
	}
}

async function captionsViaAudioTranscription(
	id: string,
	meta: VideoMeta | null,
	accepted: readonly string[],
	signal?: AbortSignal,
): Promise<FetchedCaptions | null> {
	const bin = ytDlpPath();
	if (!bin || !(await canTranscribeAudio())) return null;
	const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), "lanna-audio-"));
	try {
		const { stdout } = await run(
			bin,
			[
				"-x",
				"--audio-format",
				"mp3",
				"--audio-quality",
				"6",
				"--no-warnings",
				"--no-playlist",
				"--print-json",
				"-o",
				path.join(dir, "%(id)s.%(ext)s"),
				videoUrl(id),
			],
			{ timeout: 300_000, maxBuffer: 64 * 1024 * 1024, signal, windowsHide: true, env: subprocessEnv() },
		);
		const info = JSON.parse(stdout.trim().split("\n").pop() ?? "{}") as {
			title?: string;
			channel?: string;
			uploader?: string;
			duration?: number;
		};
		const file = (await fs.promises.readdir(dir)).find((candidate) => candidate.endsWith(".mp3"));
		if (!file) return null;
		const transcribed = await transcribeAudioFile(
			path.join(dir, file),
			accepted,
			meta?.title ?? info.title?.trim(),
			signal,
		);
		if (!transcribed) return null;
		if (!accepted.includes(transcribed.language)) throw notThisLanguage(transcribed.language, meta);
		if (!transcribed.cues.length) return null;
		const { cues, via } = transcribed;
		return {
			meta: {
				id,
				title: meta?.title ?? info.title?.trim() ?? `YouTube ${id}`,
				...(meta?.channel || info.channel || info.uploader
					? { channel: (meta?.channel ?? info.channel ?? info.uploader)! }
					: {}),
				...(meta?.channelId ? { channelId: meta.channelId } : {}),
				durationSec: meta?.durationSec || Number(info.duration) || transcribed.durationSec || 0,
			},
			cues,
			source: { kind: "transcription", trackLang: transcribed.language, via },
			raw: {
				ext: "json",
				text: cuesToJson3(cues),
			},
		};
	} finally {
		await fs.promises.rm(dir, { recursive: true, force: true });
	}
}

/** Another of the learner's languages that a video is spoken in. */
interface ElsewhereProfile {
	profile: string;
	english: string;
}

export class NoCaptionsError extends Error {
	constructor(
		message: string,
		public readonly meta: { title: string; channel?: string; durationSec: number } | null,
		public readonly canTranscribe: boolean,
		public readonly elsewhere: ElsewhereProfile | null = null,
	) {
		super(message);
		this.name = "NoCaptionsError";
	}
}

/** The language a video is spoken in, from its caption tracks: YouTube's
 *  automatic track is made from the audio, so it names the spoken language.
 *  Without one, a single language among the tracks is taken; several human
 *  tracks could all be translations, so no guess is made. */
export function spokenLanguage(tracks: readonly CaptionTrack[]): string | null {
	const base = (t: CaptionTrack) => t.languageCode.toLowerCase().split("-")[0]!;
	const auto = tracks.find((t) => t.kind === "asr");
	if (auto) return base(auto);
	const all = new Set(tracks.map(base));
	return all.size === 1 ? [...all][0]! : null;
}

/** The learner's other language profile that `tracks` say a video is in, when
 *  it is ready to take it (it has its words). */
function elsewhereFor(spoken: string): ElsewhereProfile | null {
	for (const id of shownProfiles()) {
		if (id === activeProfile()) continue;
		const info = profileLanguage(id);
		if (info?.code === spoken && fs.existsSync(curriculumFile(id, "lexicon.json")))
			return { profile: id, english: info.english };
	}
	return null;
}

export function elsewhereProfile(tracks: readonly CaptionTrack[]): ElsewhereProfile | null {
	const spoken = spokenLanguage(tracks);
	return spoken ? elsewhereFor(spoken) : null;
}

export function notThisLanguage(
	spoken: string,
	meta: { title: string; channel?: string; durationSec: number } | null,
): NoCaptionsError {
	const elsewhere = elsewhereFor(spoken);
	const wanted = captionLangs().map(captionLanguageName).join(" or ");
	const why = elsewhere
		? `This video is in ${elsewhere.english}, not ${wanted}. It belongs in your ${elsewhere.english} profile.`
		: `This video is in ${captionLanguageName(spoken)}, not ${wanted}.`;
	return new NoCaptionsError(why, meta, false, elsewhere);
}

/** The captions of a video in the first of the caption languages it has
 *  (Slovak, then Czech), from the first source that has them: YouTube's
 *  player API, the watch page, yt-dlp; then, only when asked, a
 *  transcription of the audio, which must be spoken in one of them. A kept track is reused. */
export async function fetchCaptions(
	id: string,
	opts: {
		transcribe?: boolean;
		lang?: string;
		signal?: AbortSignal;
		onStage?: (s: PrepareStage) => void;
		/** A TikTok uploader's `@handle`, for the link yt-dlp opens. */
		handle?: string;
	} = {},
): Promise<FetchedCaptions> {
	const langs = opts.lang ? [opts.lang] : captionLangs();
	if (isSpotifyId(id)) {
		return captionsForSpotify(id, langs, opts.signal, opts.onStage);
	}
	if (isTikTokId(id)) {
		return captionsForTikTok(id, langs, opts.signal, opts.onStage, opts.handle);
	}
	let meta: VideoMeta | null = null;
	const errors: string[] = [];
	for (const get of [metaFromInnertube, metaFromWatchPage]) {
		try {
			meta = await get(id, opts.signal);
			if (meta) {
				const track = pickTrack(meta.tracks, langs);
				if (track) {
					const got = await fetchTrack(track, opts.signal);
					if (got)
						return {
							meta: {
								id,
								title: meta.title,
								...(meta.channel ? { channel: meta.channel } : {}),
								...(meta.channelId ? { channelId: meta.channelId } : {}),
								durationSec: meta.durationSec,
							},
							cues: got.cues,
							source: {
								kind: track.kind === "asr" ? "auto-captions" : "captions",
								trackLang: track.languageCode,
								...(track.name ? { trackName: track.name } : {}),
								via: meta.via,
							},
							raw: { ext: got.ext, text: got.text },
						};
					errors.push(`${meta.via}: the caption track came back empty`);
				} else if (meta.tracks.length === 0 && meta.via === "innertube") {
					// The app client sometimes lists no tracks at all: the
					// watch page knows better.
					continue;
				} else break;
			}
		} catch (err) {
			errors.push(
				`${get === metaFromInnertube ? "innertube" : "watch-page"}: ${err instanceof Error ? err.message : String(err)}`,
			);
		}
	}
	try {
		const viaDlp = await captionsViaYtDlp(id, langs, opts.signal);
		if (viaDlp) return viaDlp;
	} catch (err) {
		errors.push(`yt-dlp: ${err instanceof Error ? err.message : String(err)}`);
	}
	const canTranscribe = await canTranscribeAudio();
	if (opts.transcribe && canTranscribe) {
		opts.onStage?.("transcribing");
		const got = await captionsViaAudioTranscription(id, meta, langs, opts.signal);
		if (got) return got;
		errors.push("transcription: no speech found");
	}
	const wanted = langs.map(captionLanguageName).join(" or ");
	// A caller that chose `lang` wants that language, so no other profile is suggested.
	const elsewhere = meta && !opts.lang ? elsewhereProfile(meta.tracks) : null;
	const why = elsewhere
		? `This video is in ${elsewhere.english}, not ${wanted}. It belongs in your ${elsewhere.english} profile.`
		: meta
			? meta.tracks.length
				? `This video has captions in ${[...new Set(meta.tracks.map((t) => t.languageCode))].join(", ")} but none in ${wanted}.`
				: `This video has no captions at all.`
			: `YouTube did not answer for this video${errors.length ? ` (${errors[errors.length - 1]})` : ""}.`;
	throw new NoCaptionsError(
		`${why}${!elsewhere && (!meta || meta.tracks.length === 0) ? (canTranscribe ? " The audio can be transcribed instead." : " Transcribing the audio needs yt-dlp on the PATH and local Whisper or an ElevenLabs/Deepgram key.") : ""}`,
		meta
			? { title: meta.title, ...(meta.channel ? { channel: meta.channel } : {}), durationSec: meta.durationSec }
			: null,
		canTranscribe,
		elsewhere,
	);
}

// ─── Translation and questions on the cheap slot ────────────────────────────

type PromptLang = Pick<LanguageInfo, "english" | "promptExamples">;

function translateSystem(lang: PromptLang = activeLanguage(), into: string = "English"): string {
	const name = lang.english;
	const x = lang.promptExamples ?? {};
	return `You translate the lines of a ${name} video's subtitles into natural ${into} for a learner who watches with both languages on screen. You answer with ONE JSON object and nothing else: {"t": ["...", "..."]} — exactly one ${into} string per ${name} line, in the same order, the same count.

Rules:
- One ${into} string per line, covering only that line's own words: never pull in words from the next line or repeat the previous one.
- Lines are cut by length, so a sentence often runs across lines. Read the lines around each one to see what it means, then write the line as natural ${into} for its own words. A line that stops mid-sentence ends with "…", and the line that carries on starts with "…".
- Automatic captions have no punctuation, wrong words, false starts and repeats${x.captionNoise ? ` (${x.captionNoise})` : ""}: translate what the speaker most likely meant, and say a repeat or false start once.
- Keep names as they are. Keep it plain; no notes, no brackets, no alternatives.`;
}

function renderSystem(name: string = activeLanguage().english): string {
	return `You rewrite the lines of a video's subtitles into ${name}, for a language app that measures how much of the video a ${name} learner already knows. The subtitles are in a closely related language (the ask names it). You answer with ONE JSON object and nothing else: {"t": ["...", "..."]} — exactly one ${name} string per line, in the same order, the same count.

Rules:
- Say each line the way a ${name} speaker would say it, with the same meaning and as close to the original words as ${name} allows: change a word only where the two languages differ (spelling, endings, vocabulary), and leave a word that is the same in both.
- Never summarize, add or drop words; a line that stops mid-sentence stays cut, and the lines around it are context only.
- Keep names as they are. Keep it plain; no notes, no brackets, no alternatives.`;
}

function questionsSystem(name: string = activeLanguage().english): string {
	return `You write comprehension questions in ${name} about a video, for one learner inside a language app. You answer with ONE JSON object and nothing else: {"questions": [{"kind": "recall", "q": "...", "options": ["...", "...", "..."], "answer": 0}]}.

Rules:
- The questions test whether the video was understood: what was said, why, what someone meant. Never grammar, never trivia the video did not say.
- Write the questions and the options at the learner's level, in simple ${name} the learner can read; the options short and all the same shape; the wrong ones plausible (things the video mentions, or a near meaning), never silly. The right one at a different index each time. "answer" is the index of the right option.
- Follow the brief's plan: that many questions, of those kinds in that order, with that many options each; mark each question with its "kind".`;
}

interface PrepareOptions {
	/** Test seam: a scripted engine replaces the cheap slot's. */
	engine?: PiEngine;
	model?: string;
	/** Test seam: captions without YouTube. */
	captions?: (id: string) => Promise<FetchedCaptions>;
	/** Transcribe the audio when the video has no captions (yt-dlp + Whisper / ElevenLabs / Deepgram). */
	transcribe?: boolean;
	now?: Date;
	/** Prepare again even when the video is already in the library. */
	force?: boolean;
	/** Prepare only this stretch of the video (src/core/fragments.ts): only its
	 *  lines are translated and questioned, whatever the video's length. The
	 *  library keeps one cut of a video; a different one replaces it. */
	range?: FragmentRange;
	/** Skip the questions (no model call); tests only. */
	questions?: boolean;
	signal?: AbortSignal;
}

function stepOf(u: Usage): StoryUsage["steps"][number] {
	return {
		inputTokens: u.input,
		outputTokens: u.output,
		cacheReadTokens: u.cacheRead,
		cacheWriteTokens: u.cacheWrite,
		cacheWrite1hTokens: u.cacheWrite1h ?? 0,
		reasoningTokens: u.reasoning,
	};
}

const TIKTOK_HANDLE_TOKEN = /^@?([\w.-]+)$/;

export function resolveTikTokChannelHandle(
	uploader?: string | null,
	channel?: string | null,
	knownHandle?: string | null,
): string | undefined {
	for (const candidate of [uploader, channel, knownHandle]) {
		const trimmed = candidate?.trim();
		if (!trimmed) continue;
		const match = TIKTOK_HANDLE_TOKEN.exec(trimmed);
		if (match) return `@${match[1]!}`;
	}
	const fallback = (uploader ?? channel ?? knownHandle)?.trim();
	return fallback ? `@${fallback.replace(/^@/, "")}` : undefined;
}

let cachedRunSubagent: typeof import("../agent/subagents/pi-run.ts").runSubagent | null = null;

async function ask(engine: PiEngine, system: string, prompt: string, usage: StoryUsage): Promise<string> {
	cachedRunSubagent ??= (await import("../agent/subagents/pi-run.ts")).runSubagent;
	const { text } = await cachedRunSubagent([], {
		role: "researcher",
		engine,
		systemPrompt: system,
		prompt,
		maxTurns: 1,
		onUsage: (u) => usage.steps.push(stepOf(u)),
	});
	return text;
}

/** Lines per translation call: enough context to translate well, few
 *  enough that a miscount is cheap to redo. */
const TRANSLATE_CHUNK = 40;

/** Most words one watching sends to the review deck: the app's own cap, so a long video does not flood it. */
const WATCH_WORDS_MAX = 12;

/** What a chunked ask wants of the model: the translation of the lines, or
 *  (foreign captions) their Slovak rendering. */
interface ChunkJob {
	system: () => string;
	/** The line before the lines to do, e.g. "Translate these 40 lines, one English string each". */
	ask: (n: number) => string;
	/** What the context lines are not asked for. */
	skip: string;
}
const translateJob = (into: string): ChunkJob => ({
	system: () => translateSystem(activeLanguage(), into),
	ask: (n) => `Translate these ${n} lines into ${into}, one string each, same order`,
	skip: "translate",
});
const RENDER_JOB: ChunkJob = {
	system: () => renderSystem(),
	ask: (n) => `Rewrite these ${n} lines in ${activeLanguage().english}, one string each, same order`,
	skip: "rewrite",
};

export async function translateLines(
	engine: PiEngine,
	lines: readonly string[],
	usage: StoryUsage,
	title: string,
	trackLang: string = code(),
	into: Lang = "en",
): Promise<string[]> {
	const foreign =
		trackLang !== code()
			? `These subtitles are in ${captionLanguageName(trackLang)}, not ${activeLanguage().english}: translate what is said.`
			: "";
	return askInChunks(engine, lines, usage, title, foreign, translateJob(languageName(into)));
}

/** Foreign captions only: each line said in Slovak, so the known-word share can
 *  be measured on Slovak words. One line per line; "" for a line the model
 *  could not count back. */
export async function renderInLanguage(
	engine: PiEngine,
	lines: readonly string[],
	usage: StoryUsage,
	title: string,
	trackLang: string,
): Promise<string[]> {
	return askInChunks(
		engine,
		lines,
		usage,
		title,
		`These subtitles are in ${captionLanguageName(trackLang)}.`,
		RENDER_JOB,
	);
}

const TRANSLATE_CONCURRENCY = 3;

async function askInChunks(
	engine: PiEngine,
	lines: readonly string[],
	usage: StoryUsage,
	title: string,
	foreign: string,
	job: ChunkJob,
): Promise<string[]> {
	const chunks: Array<{ chunk: readonly string[]; before: readonly string[]; after: readonly string[]; from: number }> =
		[];
	for (let at = 0; at < lines.length; at += TRANSLATE_CHUNK) {
		const chunk = lines.slice(at, at + TRANSLATE_CHUNK);
		chunks.push({
			chunk,
			before: lines.slice(Math.max(0, at - 3), at),
			after: lines.slice(at + chunk.length, at + chunk.length + 3),
			from: at + 1,
		});
	}
	if (chunks.length <= 1) {
		const single = chunks[0];
		return single
			? translateChunk(
					engine,
					single.chunk,
					single.before,
					single.after,
					single.from,
					lines.length,
					title,
					usage,
					foreign,
					job,
				)
			: [];
	}
	const results: string[][] = new Array(chunks.length);
	let nextIndex = 0;
	const worker = async () => {
		while (nextIndex < chunks.length) {
			const currentIndex = nextIndex;
			nextIndex += 1;
			const spec = chunks[currentIndex]!;
			results[currentIndex] = await translateChunk(
				engine,
				spec.chunk,
				spec.before,
				spec.after,
				spec.from,
				lines.length,
				title,
				usage,
				foreign,
				job,
			);
		}
	};
	await Promise.all(Array.from({ length: Math.min(TRANSLATE_CONCURRENCY, chunks.length) }, worker));
	return results.flat();
}

/** One chunk asked for as a whole, then once more. A chunk the model still
 *  miscounts is split in two, and each half is asked on its own with the
 *  lines around it as context: a shorter ask miscounts less often. */
async function translateChunk(
	engine: PiEngine,
	chunk: readonly string[],
	before: readonly string[],
	after: readonly string[],
	from: number,
	total: number,
	title: string,
	usage: StoryUsage,
	foreign: string,
	job: ChunkJob,
): Promise<string[]> {
	const prompt = [
		`Video: "${title}". Lines ${from}–${from + chunk.length - 1} of ${total}.`,
		foreign,
		before.length
			? `For context, the lines just before (do not ${job.skip} these):\n${before.map((l) => `  ${l}`).join("\n")}`
			: "",
		after.length
			? `For context, the lines just after (do not ${job.skip} these):\n${after.map((l) => `  ${l}`).join("\n")}`
			: "",
		`${job.ask(chunk.length)}:\n${JSON.stringify(chunk, null, 0)}`,
	]
		.filter(Boolean)
		.join("\n\n");
	let lastError: unknown;
	for (let attempt = 0; attempt < 2; attempt++) {
		try {
			return parseTranslations(
				await ask(
					engine,
					job.system(),
					attempt
						? `${prompt}\n\nYour last answer had the wrong number of lines. Return exactly ${chunk.length}.`
						: prompt,
					usage,
				),
				chunk.length,
			);
		} catch (err) {
			lastError = err;
		}
	}
	const failed = lastError instanceof Error ? lastError : new Error(String(lastError));
	if (chunk.length < 2) {
		// A line the model cannot count back into its answer stays in the
		// video with no English, rather than refusing the whole video; the
		// blanks are counted and shown.
		if (/^(the model returned|the model's|no JSON)/.test(failed.message)) return chunk.map(() => "");
		throw failed;
	}
	const half = Math.ceil(chunk.length / 2);
	const first = await translateChunk(
		engine,
		chunk.slice(0, half),
		before,
		[...chunk.slice(half), ...after].slice(0, 3),
		from,
		total,
		title,
		usage,
		foreign,
		job,
	);
	const second = await translateChunk(
		engine,
		chunk.slice(half),
		[...before, ...chunk.slice(0, half)].slice(-3),
		after,
		from + half,
		total,
		title,
		usage,
		foreign,
		job,
	);
	return [...first, ...second];
}

async function questionsFor(
	engine: PiEngine,
	segments: readonly { sk: string; en: string }[],
	k: KnownWords,
	title: string,
	usage: StoryUsage,
): Promise<StoryQuestion[]> {
	const plan = QUESTION_PLAN[k.level];
	// The whole transcript when it fits; the Slovak alone past that.
	const full = segments.map((s) => `${s.sk} — ${s.en}`).join("\n");
	const transcript =
		full.length <= 24_000
			? full
			: segments
					.map((s) => s.sk)
					.join("\n")
					.slice(0, 30_000);
	const prompt = [
		`Video: "${title}".`,
		`Learner level: ${k.level}.`,
		questionLine(k.level),
		`Transcript (${activeLanguage().english}${full.length <= 24_000 ? " — English" : ""}):\n${transcript}`,
	].join("\n\n");
	const text = await ask(engine, questionsSystem(), prompt, usage);
	const start = text.indexOf("{");
	const end = text.lastIndexOf("}");
	let raw: unknown = null;
	try {
		raw = JSON.parse(text.slice(start, end + 1));
	} catch {
		return [];
	}
	return questionsFrom((raw as { questions?: unknown })?.questions)
		.slice(0, plan.count)
		.map((q, i) => (q.kind ? q : { ...q, kind: plan.kinds[i] ?? "recall" }));
}

// ─── Preparing a video ──────────────────────────────────────────────────────

const stages = processWide(
	"watch.stages",
	() => new Map<string, { stage: PrepareStage; error?: string; at: number }>(),
);
const inFlight = processWide("watch.inFlight", () => new Map<string, Promise<VideoRecord>>());

/** Is the kept record the cut asked for: the whole video, or this stretch? */
function sameCut(kept: VideoRecord, range: FragmentRange | undefined): boolean {
	if (!range) return !kept.fragment;
	return (
		!!kept.fragment &&
		Math.abs(kept.fragment.startSec - range.startSec) < 1.5 &&
		Math.abs(kept.fragment.endSec - range.endSec) < 1.5
	);
}

export function prepareStage(id: string): { stage: PrepareStage; error?: string } | null {
	const s = stages.get(id);
	return s ? { stage: s.stage, ...(s.error ? { error: s.error } : {}) } : null;
}

const taskIdOf = (id: string) => `video:${id}`;

function setStage(id: string, stage: PrepareStage, error?: string) {
	stages.set(id, { stage, ...(error ? { error } : {}), at: Date.now() });
	if (stage !== "done" && stage !== "error") updateTask(taskIdOf(id), { step: PREPARE_STAGE_LINE[stage] });
	// Finished entries fade after a minute, so the library's "preparing"
	// list stays honest.
	if (stage === "done" || stage === "error")
		setTimeout(() => stages.get(id)?.stage === stage && stages.delete(id), 60_000).unref?.();
}

const DIGITS_ONLY_RE = /^\p{N}+$/u;
const LEADING_DIGIT_RE = /^\p{N}/u;

interface ResolvedWordMeta {
	slug?: string;
	lemma?: string;
	gloss?: string;
	cat?: string;
	gender?: string;
	fresh?: true;
	assumed?: true;
}

interface GlossCacheBucket {
	met: ReadonlySet<string>;
	langTag: string;
	entries: Map<string, ResolvedWordMeta>;
}

const glossWordCache = processWide(
	"watch.glossWordCache",
	() => new WeakMap<Lexicon, WeakMap<Set<string>, GlossCacheBucket>>(),
);
const readmesCheckedDirs = processWide("watch.readmesChecked", () => new Set<string>());

function ensureReadmesOnce(): void {
	const mediaDir = PATHS.media;
	if (readmesCheckedDirs.has(mediaDir) && fs.existsSync(path.join(mediaDir, "README.md"))) return;
	ensureReadmes();
	readmesCheckedDirs.add(mediaDir);
}

function pickExactFormEntry(list: readonly LexiconEntry[] | undefined, known: Set<string>): LexiconEntry | undefined {
	if (!list || list.length === 0) return undefined;
	if (list.length === 1) return list[0];
	let best = list[0]!;
	let bestKnown = known.has(best.slug) ? 1 : 0;
	let bestRank = best.rank ?? 1e9;
	for (let index = 1; index < list.length; index += 1) {
		const candidate = list[index]!;
		const candidateKnown = known.has(candidate.slug) ? 1 : 0;
		const candidateRank = candidate.rank ?? 1e9;
		if (candidateKnown > bestKnown || (candidateKnown === bestKnown && candidateRank < bestRank)) {
			best = candidate;
			bestKnown = candidateKnown;
			bestRank = candidateRank;
		}
	}
	return best;
}

function wordMetaResolver(
	lexicon: Lexicon | null,
	known: KnownWords,
	langTag: string,
): (lower: string, isName: boolean) => ResolvedWordMeta {
	let cache: Map<string, ResolvedWordMeta>;
	if (lexicon) {
		let byKnown = glossWordCache.get(lexicon);
		if (!byKnown) {
			byKnown = new WeakMap();
			glossWordCache.set(lexicon, byKnown);
		}
		const bucket = byKnown.get(known.expected);
		if (bucket && bucket.met === known.met && bucket.langTag === langTag) {
			cache = bucket.entries;
		} else {
			cache = new Map();
			byKnown.set(known.expected, { met: known.met, langTag, entries: cache });
		}
	} else {
		cache = new Map();
	}

	const byForm = lexicon?.byForm;
	return (lower: string, isName: boolean): ResolvedWordMeta => {
		const cacheKey = isName ? `${lower}\0N` : lower;
		const hit = cache.get(cacheKey);
		if (hit) return hit;

		const exactList = byForm?.get(lower);
		const exactEntry = exactList?.length ? pickExactFormEntry(exactList, known.expected) : undefined;
		const resolved =
			exactEntry ?? (lexicon ? resolveWord(lexicon, lower, known.expected, { stem: !isName }) : undefined);
		const grammar = grammarWord(lower);
		const entry = grammar && !exactEntry ? undefined : resolved;

		let meta: ResolvedWordMeta;
		if (entry) {
			meta = {
				slug: entry.slug,
				lemma: entry.sk,
				gloss: entry.en,
				cat: entry.cat,
				...(entry.gender ? { gender: entry.gender } : {}),
			};
			if (!known.expected.has(entry.slug) && !grammar) meta.fresh = true;
			else if (!grammar && entry.cat !== "Places" && !known.met.has(entry.slug)) meta.assumed = true;
		} else if (grammar) {
			meta = { lemma: grammar.lemma, gloss: grammar.gloss, cat: "Grammar" };
		} else {
			meta = isName ? {} : { fresh: true };
		}
		cache.set(cacheKey, meta);
		return meta;
	};
}

function collectLineTokensAndNames(
	lines: readonly { sk: string }[],
	lexicon: Lexicon | null,
	langTag: string,
): { tokenized: Array<ReturnType<typeof tokenize>>; names: Set<string> } {
	const names = new Set(STORY_NAMES);
	const byForm = lexicon?.byForm;
	const tokenized: Array<ReturnType<typeof tokenize>> = new Array(lines.length);
	for (let lineIndex = 0; lineIndex < lines.length; lineIndex += 1) {
		const tokens = tokenize(lines[lineIndex]!.sk);
		tokenized[lineIndex] = tokens;
		let first = true;
		for (let tokenIndex = 0; tokenIndex < tokens.length; tokenIndex += 1) {
			const token = tokens[tokenIndex]!;
			if (!token.word) continue;
			const firstChar = token.text.charAt(0);
			if (!first && firstChar !== fastLower(firstChar, langTag) && !LEADING_DIGIT_RE.test(token.text)) {
				const lower = fastLower(token.text, langTag);
				if (!byForm?.get(lower)?.length) names.add(foldDiacritics(lower));
			}
			first = false;
		}
	}
	return { tokenized, names };
}

export function glossSegments(
	lines: readonly { start: number; end: number; sk: string }[],
	en: readonly string[],
	lexicon: Lexicon | null,
	known: KnownWords,
): VideoSegment[] {
	const langTag = activeLanguage().tag;
	const { tokenized, names } = collectLineTokensAndNames(lines, lexicon, langTag);
	const resolveMeta = wordMetaResolver(lexicon, known, langTag);
	const segments: VideoSegment[] = new Array(lines.length);

	for (let lineIndex = 0; lineIndex < lines.length; lineIndex += 1) {
		const line = lines[lineIndex]!;
		const rawTokens = tokenized[lineIndex]!;
		const outTokens: StoryToken[] = new Array(rawTokens.length);
		let seenWord = false;
		for (let tokenIndex = 0; tokenIndex < rawTokens.length; tokenIndex += 1) {
			const rawToken = rawTokens[tokenIndex]!;
			if (!rawToken.word) {
				outTokens[tokenIndex] = { text: rawToken.text, word: false };
				continue;
			}
			const first = !seenWord;
			seenWord = true;
			if (DIGITS_ONLY_RE.test(rawToken.text)) {
				outTokens[tokenIndex] = { text: rawToken.text, word: true };
				continue;
			}
			const firstChar = rawToken.text.charAt(0);
			const capital = firstChar !== fastLower(firstChar, langTag);
			const lower = fastLower(rawToken.text, langTag);
			const isName = capital && (!first || names.has(foldDiacritics(lower)));
			const meta = resolveMeta(lower, isName);
			const token: StoryToken = { text: rawToken.text, word: true };
			if (meta.slug) token.slug = meta.slug;
			if (meta.lemma) token.lemma = meta.lemma;
			if (meta.gloss) token.gloss = meta.gloss;
			if (meta.cat) token.cat = meta.cat;
			if (meta.gender) token.gender = meta.gender;
			if (meta.fresh) token.fresh = true;
			if (meta.assumed) token.assumed = true;
			outTokens[tokenIndex] = token;
		}
		segments[lineIndex] = {
			i: lineIndex,
			start: line.start,
			end: line.end,
			sk: line.sk,
			en: en[lineIndex] ?? "",
			tokens: outTokens,
		};
	}
	return segments;
}

export function measureSegmentStats(
	segments: readonly { tokens: readonly StoryToken[] }[],
	langTag: string = activeLanguage().tag,
): { coverage: number; expected: number; wordCount: number; unknownCount: number } {
	let wordCount = 0;
	let knownCount = 0;
	let expectedCount = 0;
	const unknown = new Set<string>();
	for (const segment of segments) {
		for (const token of segment.tokens) {
			if (!token.word) continue;
			wordCount += 1;
			if (!token.fresh) {
				expectedCount += 1;
				if (!token.assumed) knownCount += 1;
			}
			if (token.fresh || token.assumed) {
				unknown.add(token.slug ?? fastLower(token.text, langTag));
			}
		}
	}
	return {
		coverage: Math.round((wordCount === 0 ? 1 : knownCount / wordCount) * 1000) / 1000,
		expected: Math.round((wordCount === 0 ? 1 : expectedCount / wordCount) * 1000) / 1000,
		wordCount,
		unknownCount: unknown.size,
	};
}

export function measurePlainLines(
	lines: readonly string[],
	lexicon: Lexicon | null,
	known: KnownWords,
): { coverage: number; expected: number; wordCount: number; unknownCount: number } {
	const langTag = activeLanguage().tag;
	const { tokenized, names } = collectLineTokensAndNames(
		lines.map((sk) => ({ sk })),
		lexicon,
		langTag,
	);
	const resolveMeta = wordMetaResolver(lexicon, known, langTag);
	let wordCount = 0;
	let knownCount = 0;
	let expectedCount = 0;
	const unknown = new Set<string>();

	for (let lineIndex = 0; lineIndex < tokenized.length; lineIndex += 1) {
		const rawTokens = tokenized[lineIndex]!;
		let seenWord = false;
		for (let tokenIndex = 0; tokenIndex < rawTokens.length; tokenIndex += 1) {
			const rawToken = rawTokens[tokenIndex]!;
			if (!rawToken.word) continue;
			const first = !seenWord;
			seenWord = true;
			wordCount += 1;
			if (DIGITS_ONLY_RE.test(rawToken.text)) {
				knownCount += 1;
				expectedCount += 1;
				continue;
			}
			const firstChar = rawToken.text.charAt(0);
			const capital = firstChar !== fastLower(firstChar, langTag);
			const lower = fastLower(rawToken.text, langTag);
			const isName = capital && (!first || names.has(foldDiacritics(lower)));
			const meta = resolveMeta(lower, isName);
			if (!meta.fresh) {
				expectedCount += 1;
				if (!meta.assumed) knownCount += 1;
			}
			if (meta.fresh || meta.assumed) {
				unknown.add(meta.slug ?? lower);
			}
		}
	}
	return {
		coverage: Math.round((wordCount === 0 ? 1 : knownCount / wordCount) * 1000) / 1000,
		expected: Math.round((wordCount === 0 ? 1 : expectedCount / wordCount) * 1000) / 1000,
		wordCount,
		unknownCount: unknown.size,
	};
}

/** Prepare a video from a pasted link: fetch, cut, translate, gloss,
 *  question, keep. One preparation per video at a time; a second caller
 *  waits for the first. */
export function prepareVideo(url: string, opts: PrepareOptions = {}): Promise<VideoRecord> {
	const id = parseVideoUrl(url);
	if (!id)
		return Promise.reject(
			new Error(
				"That is not a YouTube, TikTok or Spotify link. Paste a youtube.com/watch, youtu.be, shorts, tiktok.com/@…/video or open.spotify.com/track link.",
			),
		);
	const range = opts.range;
	if (
		range &&
		!(
			Number.isFinite(range.startSec) &&
			Number.isFinite(range.endSec) &&
			range.startSec >= 0 &&
			range.endSec - range.startSec >= FRAGMENT_PICK_MIN_SEC &&
			range.endSec - range.startSec <= FRAGMENT_PICK_MAX_SEC
		)
	) {
		return Promise.reject(
			new Error(
				`A fragment is between ${FRAGMENT_PICK_MIN_SEC} seconds and ${FRAGMENT_PICK_MAX_SEC / 60} minutes long.`,
			),
		);
	}
	const key = range ? `${id}@${Math.round(range.startSec)}-${Math.round(range.endSec)}` : id;
	const existing = inFlight.get(key);
	if (existing) return existing;
	const job = (async () => {
		const now = opts.now ?? new Date();
		const hasStored = videoStore.listSnapshot().entries.some((entry) => entry.id === id);
		const kept = hasStored ? videoStore.get(id) : null;
		if (!opts.force && kept && sameCut(kept, range)) return kept;
		const task = startTask({
			id: taskIdOf(id),
			kind: "video",
			title:
				kept?.title ??
				(isSpotifyId(id) ? `Spotify ${id.slice(3)}` : isTikTokId(id) ? `TikTok ${id.slice(3)}` : `Video ${id}`),
			step: PREPARE_STAGE_LINE.captions,
		});
		const signal = opts.signal ? AbortSignal.any([opts.signal, task.signal]) : task.signal;
		setStage(id, "captions");
		const lexicon = loadLexicon();
		const k = knownWords(lexicon);
		const fetched = await (opts.captions
			? opts.captions(id)
			: fetchCaptions(id, {
					transcribe: opts.transcribe,
					signal,
					onStage: (s) => setStage(id, s),
					handle: tikTokHandleIn(url) ?? kept?.channel,
				}));
		if (range ? fetched.meta.durationSec > FRAGMENT_SOURCE_MAX_SEC : fetched.meta.durationSec > MAX_VIDEO_SEC)
			throw new Error(
				`This video is ${Math.round(fetched.meta.durationSec / 60)} minutes long. Pick one under ${MAX_VIDEO_SEC / 60} minutes; a session is one video.`,
			);
		signal.throwIfAborted();
		updateTask(taskIdOf(id), { title: fetched.meta.title });
		const lines = range
			? segmentCues(fetched.cues).filter((l) => l.start >= range.startSec - 0.5 && l.end <= range.endSec + 0.5)
			: segmentCues(fetched.cues).slice(0, MAX_SEGMENTS);
		if (lines.length === 0)
			throw new Error(range ? "The captions have no speech in that stretch." : "The captions are empty.");
		if (fetched.raw) {
			try {
				videoStore.putCaptions(id, fetched.source.trackLang, fetched.raw.ext, fetched.raw.text);
			} catch {
				// the raw track is a courtesy
			}
		}
		let engine = opts.engine;
		let model = opts.model;
		if (!engine) {
			const resolved = await loadStoryEngine();
			if (!resolved) throw new Error("No model is configured. Pick one in Settings → AI models.");
			engine = resolved.engine;
			model ??= resolved.model;
		}
		const usage: StoryUsage = { model: model ?? "faux:faux", steps: [] };
		setStage(id, "translating");
		const into = translationLanguage(progressStore.read().goal, code());
		let modelFailure: string | null = null;
		const keepWithoutModel = (err: unknown): null => {
			if (signal.aborted || (err instanceof Error && err.name === "AbortError")) throw err;
			modelFailure ??= describeModelError(err, model);
			return null;
		};
		const en =
			(await translateLines(
				engine,
				lines.map((l) => l.sk),
				usage,
				fetched.meta.title,
				fetched.source.trackLang,
				into,
			).catch(keepWithoutModel)) ?? lines.map(() => "");
		signal.throwIfAborted();
		const untranslated = en.filter((t) => t === "").length;
		const segments = glossSegments(lines, en, lexicon, k);
		// Foreign captions (Czech): the known-word share is measured on a Slovak rendering of the lines,
		// since Czech spellings would read as unknown words. The lines shown stay as captioned. Without a
		// usable rendering the share is left out (coverageKind "none") instead of guessed low.
		let measured = segments;
		let estimated = false;
		if (fetched.source.trackLang !== code() && !modelFailure) {
			try {
				const sk = await renderInLanguage(
					engine,
					lines.map((l) => l.sk),
					usage,
					fetched.meta.title,
					fetched.source.trackLang,
				);
				signal.throwIfAborted();
				if (sk.filter(Boolean).length >= lines.length * 0.9) {
					measured = glossSegments(
						lines.map((l, i) => ({ ...l, sk: sk[i] || l.sk })),
						en,
						lexicon,
						k,
					);
					estimated = true;
				}
			} catch (err) {
				if (err instanceof Error && err.name === "AbortError") throw err;
			}
		}
		let questions: StoryQuestion[] = [];
		if (opts.questions !== false && !modelFailure) {
			setStage(id, "questions");
			questions = (await questionsFor(engine, segments, k, fetched.meta.title, usage).catch(keepWithoutModel)) ?? [];
		}
		setStage(id, "saving");
		const rankOf = commonness(lexicon);
		const preTeach = pickPreTeach(measured, undefined, rankOf);
		const stats = measureSegmentStats(measured, activeLanguage().tag);
		const record: VideoRecord = {
			id,
			lang: code(),
			url: videoUrl(id, fetched.meta.channel),
			title: fetched.meta.title,
			...(fetched.meta.channel ? { channel: fetched.meta.channel } : {}),
			...(fetched.meta.channelId ? { channelId: fetched.meta.channelId } : {}),
			durationSec: range
				? Math.ceil(lines[lines.length - 1]!.end - lines[0]!.start)
				: fetched.meta.durationSec || Math.ceil(lines[lines.length - 1]!.end),
			...(range
				? {
						fragment: {
							startSec: lines[0]!.start,
							endSec: lines[lines.length - 1]!.end,
							ofSec: fetched.meta.durationSec || Math.ceil(fetched.cues[fetched.cues.length - 1]?.start ?? 0),
						},
					}
				: {}),
			source: fetched.source,
			level: k.level,
			createdAt: now.toISOString(),
			segments: estimated ? segments.map((s, i) => ({ ...s, rendered: measured[i]!.sk })) : segments,
			questions,
			preTeach,
			coverage: stats.coverage,
			expected: stats.expected,
			measure: MEASURE_VERSION,
			measuredAt: now.toISOString(),
			wordCount: stats.wordCount,
			unknownCount: stats.unknownCount,
			usage,
			translatedBy: untranslated === lines.length ? "none" : "model",
			...(untranslated ? { untranslated } : {}),
			...(into !== "en" && untranslated < lines.length ? { translatedInto: into } : {}),
			...(modelFailure && untranslated === lines.length ? { translationError: modelFailure } : {}),
			...(estimated ? { coverageEstimated: true } : {}),
		};
		signal.throwIfAborted();
		if (modelFailure) {
			const before = kept ?? videoStore.get(id);
			if (before) {
				if (before.translatedBy === "none") videoStore.put({ ...before, translationError: modelFailure });
				throw new Error(modelFailure);
			}
		}
		videoStore.put(record);
		ensureReadmesOnce();
		setStage(id, "done");
		finishTask(taskIdOf(id), {
			title: record.title,
			href: `/watch?id=${id}`,
			...(modelFailure
				? {
						note: `Kept for later, ${record.translatedBy === "none" ? "without a translation or questions" : "without questions"}. ${modelFailure} Then open it and choose ${record.translatedBy === "none" ? "Translate" : "Regenerate"}.`,
					}
				: {}),
		});
		return record;
	})();
	inFlight.set(key, job);
	return job
		.catch((err) => {
			const message =
				err instanceof Error && err.name === "AbortError"
					? "Stopped."
					: err instanceof Error
						? err.message
						: String(err);
			setStage(id, "error", message);
			failTask(
				taskIdOf(id),
				message,
				err instanceof NoCaptionsError && err.canTranscribe
					? { label: "Transcribe the audio", url, transcribe: true }
					: undefined,
			);
			throw err;
		})
		.finally(() => inFlight.delete(key));
}

/** Start a preparation and answer as soon as it is safely under way: a kept
 *  video, or an error from the captions step (no captions, a video in another
 *  language, no model), comes back as before; once the lines are being
 *  translated, the rest runs as the task and this answers `background`.
 *  Before, the route ignored `background` and held the request through the
 *  whole translation, so the shelf showed its own "Adding" row next to the
 *  task's row for the same video until the end. */
export async function prepareVideoInBackground(
	url: string,
	opts: PrepareOptions & { pollMs?: number } = {},
): Promise<VideoRecord | { background: true; id: string }> {
	const id = parseVideoUrl(url);
	const job = prepareVideo(url, opts);
	// A failure after the answer is on the task (failTask), not unhandled here.
	job.catch(() => undefined);
	if (!id) return job;
	let timer: ReturnType<typeof setInterval> | undefined;
	const underWay = new Promise<{ background: true; id: string }>((resolve) => {
		timer = setInterval(() => {
			const s = prepareStage(id)?.stage;
			if (s === "translating" || s === "questions" || s === "saving") resolve({ background: true, id });
		}, opts.pollMs ?? 200);
	});
	try {
		return await Promise.race([job, underWay]);
	} finally {
		clearInterval(timer);
	}
}

/** Translate a kept video's lines again, nothing else: no download, no new
 *  captions, the lines as they are. One request, plus one for questions when
 *  the video has none (the model failed on them too). Runs as the video's
 *  task; a failure is kept on the video, so its page says why. Throws at once,
 *  before any task, for an unknown video or no model. */
export function translateVideo(
	id: string,
	opts: Pick<PrepareOptions, "engine" | "model" | "questions"> = {},
): Promise<VideoRecord> {
	const kept = videoStore.get(id);
	if (!kept) throw new Error(`unknown video ${id}`);
	const existing = inFlight.get(id);
	if (existing) return existing;
	let engine = opts.engine;
	let model = opts.model;
	if (!engine && !hasStoryModel()) throw new Error("No model is configured. Pick one in Settings → AI models.");
	const job = (async () => {
		if (!engine) {
			const resolved = await loadStoryEngine();
			if (!resolved) throw new Error("No model is configured. Pick one in Settings → AI models.");
			engine = resolved.engine;
			model ??= resolved.model;
		}
		const task = startTask({
			id: taskIdOf(id),
			kind: "video",
			title: kept.title,
			step: PREPARE_STAGE_LINE.translating,
		});
		setStage(id, "translating");
		const usage: StoryUsage = { model: model ?? "faux:faux", steps: [] };
		const into = translationLanguage(progressStore.read().goal, code());
		let en: string[];
		try {
			en = await translateLines(
				engine,
				kept.segments.map((s) => s.sk),
				usage,
				kept.title,
				kept.source.trackLang,
				into,
			);
		} catch (err) {
			if (task.signal.aborted || (err instanceof Error && err.name === "AbortError")) throw err;
			const why = describeModelError(err, model);
			const now = videoStore.get(id);
			if (now) videoStore.put({ ...now, translationError: why });
			throw new Error(why);
		}
		task.signal.throwIfAborted();
		const untranslated = en.filter((t) => t === "").length;
		const lexicon = loadLexicon();
		const k = knownWords(lexicon);
		const segments = glossSegments(kept.segments, en, lexicon, k).map((s, i) =>
			kept.segments[i]!.rendered ? { ...s, rendered: kept.segments[i]!.rendered } : s,
		);
		let questions = kept.questions;
		if (!questions.length && opts.questions !== false) {
			setStage(id, "questions");
			questions = await questionsFor(engine, segments, k, kept.title, usage).catch(() => []);
		}
		task.signal.throwIfAborted();
		setStage(id, "saving");
		const { translationError: _old, untranslated: _was, translatedInto: _into, ...rest } = videoStore.get(id) ?? kept;
		const record: VideoRecord = {
			...rest,
			segments,
			questions,
			usage: { model: usage.model, steps: [...(kept.usage?.steps ?? []), ...usage.steps] },
			translatedBy: untranslated === segments.length ? "none" : "model",
			...(untranslated ? { untranslated } : {}),
			...(into !== "en" && untranslated < segments.length ? { translatedInto: into } : {}),
		};
		videoStore.put(record);
		setStage(id, "done");
		finishTask(taskIdOf(id), { title: record.title, href: `/watch?id=${id}` });
		return record;
	})();
	inFlight.set(id, job);
	return job
		.catch((err) => {
			const message =
				err instanceof Error && err.name === "AbortError"
					? "Stopped."
					: err instanceof Error
						? err.message
						: String(err);
			setStage(id, "error", message);
			failTask(taskIdOf(id), message);
			throw err;
		})
		.finally(() => inFlight.delete(id));
}

// ─── The library ────────────────────────────────────────────────────────────

/** A kept video measured by the current rule. One kept under an older rule is
 *  glossed again from its stored lines (local, no model call) and saved, so
 *  its shares match what the learner knows now. Foreign captions keep theirs:
 *  their share came from a model's rendering that is not kept. */
/** A kept video measured under an older rule, or before the learner marked
 *  words as known (E71), is glossed again from its stored lines: no model
 *  call. Foreign captions are measured on the rendering kept on each line;
 *  a foreign video kept before the rendering was kept keeps its estimate. */
export function remeasureVideo(rec: VideoRecord, now = new Date()): VideoRecord {
	const marked = knownWordStore.updatedAt();
	const stale = rec.measure !== MEASURE_VERSION || (!!marked && (!rec.measuredAt || rec.measuredAt < marked));
	if (!stale) return rec;
	const foreign = foreignCaptions({ lang: rec.lang, trackLang: rec.source.trackLang });
	if (foreign && !rec.segments.every((s) => s.rendered)) return rec;
	try {
		const lexicon = loadLexicon();
		const k = knownWords(lexicon);
		const en = rec.segments.map((s) => s.en);
		const segments = foreign ? rec.segments : glossSegments(rec.segments, en, lexicon, k);
		const measured = foreign
			? glossSegments(
					rec.segments.map((s) => ({ start: s.start, end: s.end, sk: s.rendered! })),
					en,
					lexicon,
					k,
				)
			: segments;
		const stats = measureSegmentStats(measured, activeLanguage().tag);
		const next: VideoRecord = {
			...rec,
			segments,
			coverage: stats.coverage,
			expected: stats.expected,
			wordCount: stats.wordCount,
			unknownCount: stats.unknownCount,
			preTeach: pickPreTeach(measured, undefined, commonness(lexicon)),
			measure: MEASURE_VERSION,
			measuredAt: now.toISOString(),
			...(foreign ? { coverageEstimated: true } : {}),
		};
		videoStore.put(next);
		return next;
	} catch {
		return rec;
	}
}

/** A kept video as the page should show it. */
/** The channel a kept video belongs to, for a link to it. Videos kept before the id was kept take it from the picks' check of the same video, or from a saved creator of the same name. */
function channelIdOf(
	v: { id: string; channel?: string; channelId?: string },
	scans: ReturnType<typeof discoverStore.scans>,
	creators: Array<{ id: string; name: string }>,
): string | undefined {
	return (
		v.channelId ?? scans[v.id]?.channelId ?? (v.channel ? creators.find((c) => c.name === v.channel)?.id : undefined)
	);
}

export function currentVideo(id: string): VideoRecord | null {
	const rec = videoStore.get(id);
	if (!rec) return null;
	const next = remeasureVideo(rec);
	const channelId = channelIdOf(next, discoverStore.scans(), discoverStore.creators().creators);
	return channelId ? { ...next, channelId } : next;
}

export function videoLibrary(): VideoLibraryEntry[] {
	let list = videoStore.listSnapshot().entries;
	let remeasured = false;
	for (const entry of list) {
		if (entry.measure === MEASURE_VERSION || entry.estimated) continue;
		const record = videoStore.get(entry.id);
		if (record) {
			remeasureVideo(record);
			remeasured = true;
		}
	}
	if (remeasured) list = videoStore.listSnapshot().entries;
	const watches = videoStore.watchesSnapshot().entries;
	const watchesByVideo = new Map<string, { count: number; last: WatchLogEntry }>();
	for (const watch of watches) {
		const existing = watchesByVideo.get(watch.videoId);
		if (existing) {
			existing.count += 1;
			existing.last = watch;
		} else {
			watchesByVideo.set(watch.videoId, { count: 1, last: watch });
		}
	}
	const scans = discoverStore.scansSnapshot();
	const creators = discoverStore.creators().creators;
	return list.map((video) => {
		const stats = watchesByVideo.get(video.id);
		const last = stats?.last;
		const channelId = channelIdOf(video, scans, creators);
		return {
			...video,
			...(channelId ? { channelId } : {}),
			watches: stats?.count ?? 0,
			...(last
				? {
						lastWatchedAt: last.at,
						lastScore: { correct: last.correct, total: last.total },
						...(last.mode === "step" && last.segments
							? { lastGotFirst: Math.round((last.gotFirst / last.segments) * 100) / 100 }
							: {}),
					}
				: {}),
		};
	});
}

export function watchState(tz?: number, now = new Date()): WatchState {
	const today = dayKey(now, tz);
	return {
		library: videoLibrary(),
		canPrepare: hasStoryModel(),
		translateInto: translationLanguage(progressStore.readSnapshot().record.goal, code()),
		canTranscribe: canTranscribeAudioNow(),
		preparing: [...stages.entries()]
			.filter(([, stageState]) => stageState.stage !== "done" && stageState.stage !== "error")
			.map(([id, stageState]) => ({ id, stage: stageState.stage })),
		watchedToday: videoStore.watchesSnapshot().entries.filter((watch) => watch.day === today).length,
	};
}

/** The newest video not yet watched (the daily plan's Watch task). */
export function pendingVideo(): VideoLibraryEntry | null {
	return [...videoLibrary()].reverse().find((v) => v.watches === 0) ?? null;
}

// ─── Recording a watching ───────────────────────────────────────────────────

interface WatchResultInput {
	videoId: string;
	mode: WatchMode;
	stats: SegmentStat[];
	answers: number[];
	tapped: string[];
	ms?: number;
	/** Active milliseconds since the last send (src/core/active-time.ts). */
	activeMs?: number;
	tz?: number;
}

interface WatchOutcome {
	xp: number;
	correct: number;
	total: number;
	gotFirst: number;
	gotAfter: number;
	missed: number;
	queued: string[];
	rewatch: boolean;
	summary: ProgressSummary;
}

/** A finished watching: the check is graded, the pre-taught words, the
 *  words looked up and the words of the lines not understood go to the
 *  review deck, the day gets its XP and minutes, and the watching goes to
 *  the log the milestone page reads. */
export function recordWatch(input: WatchResultInput, now = new Date()): WatchOutcome {
	const video = videoStore.get(input.videoId);
	if (!video) throw new Error(`unknown video ${input.videoId}`);
	const rewatch = videoStore.watches().some((w) => w.videoId === video.id);
	let correct = 0;
	video.questions.forEach((q, i) => {
		if (input.answers[i] === q.answer) correct++;
	});
	const total = video.questions.length;
	const stats = input.stats.filter((s) => Number.isInteger(s.i) && s.i >= 0 && s.i < video.segments.length);
	const gotFirst = stats.filter((s) => s.got === "first").length;
	const gotAfter = stats.filter((s) => s.got === "after").length;
	const missed = stats.filter((s) => s.got === "no").length;
	const xp = watchXp(video.segments.length, gotFirst, gotAfter, correct, rewatch);
	const missedWords = stats
		.filter((s) => s.got === "no")
		.flatMap((s) => video.segments[s.i]!.tokens.filter((t) => t.fresh && t.slug).map((t) => t.slug!));
	// The words the learner asked about come first, so a long video cannot crowd them out.
	const slugs = [
		...new Set([
			...input.tapped.filter((s) => /^[a-z0-9-]+$/.test(s)),
			...missedWords,
			...video.preTeach.map((w) => w.slug).filter((s): s is string => !!s),
		]),
	].slice(0, WATCH_WORDS_MAX);
	const queued = slugs.length ? enqueueWords(slugs, now) : [];
	const p = progressStore.read();
	const day = dayKey(now, input.tz);
	const d = (p.days[day] ??= { xp: 0, lessons: 0, reps: 0, reviews: 0 });
	d.watches = (d.watches ?? 0) + 1;
	d.xp += xp;
	const counted = addMinutes(d, "watch", sessionMs(input));
	p.xp += xp;
	progressStore.write(p);
	const entry: WatchLogEntry = {
		videoId: video.id,
		at: now.toISOString(),
		day,
		...(input.ms ? { ms: input.ms } : {}),
		...(input.activeMs !== undefined ? { activeMs: input.activeMs } : {}),
		minutes: Math.round(counted * 100) / 100,
		mode: input.mode,
		segments: video.segments.length,
		gotFirst,
		gotAfter,
		missed,
		replays: stats.reduce((n, s) => n + s.replays, 0),
		slowed: stats.filter((s) => s.slow).length,
		correct,
		total,
		answers: video.questions.map((_, i) => (typeof input.answers[i] === "number" ? input.answers[i]! : -1)),
		tapped: input.tapped,
		queued,
		xp,
		stats,
	};
	videoStore.appendWatch(entry);
	// The lines not understood on the first listen come back in Listen (docs/research/creator-hooks.md, proposal 7).
	try {
		// Foreign captions (Czech for Slovak) would be played in another language, and automatic ones can misspell what was said, so their lines do not come back.
		if (
			!foreignCaptions({ lang: video.lang, trackLang: video.source.trackLang }) &&
			video.source.kind !== "auto-captions"
		)
			watchRepStore.addNew(missedWatchReps(video, stats, day));
	} catch (err) {
		console.warn("[watch] could not queue the missed lines:", err instanceof Error ? err.message : err);
	}
	const existingLadder = targetLadderStore.get("watch", video.id);
	const kind = coverageKind({
		lang: video.lang,
		trackLang: video.source.trackLang,
		estimated: video.coverageEstimated,
	});
	if (existingLadder || (kind !== "none" && video.coverage < LADDER_COVERAGE_FLOOR)) {
		const rungDay = input.mode === "flow" ? 5 : 4;
		const compTotal = video.segments.length > 0 ? video.segments.length : total;
		const compRight = video.segments.length > 0 ? gotFirst : correct;
		completeLadderRung(
			{
				kind: "watch",
				targetId: video.id,
				day: rungDay,
				note:
					input.mode === "flow"
						? `${correct}/${total} questions right straight through`
						: `${gotFirst}/${video.segments.length} lines got first time`,
				comprehension: { right: compRight, total: compTotal },
				tz: input.tz,
			},
			now,
		);
	}
	return { xp, correct, total, gotFirst, gotAfter, missed, queued, rewatch, summary: progressSummary(input.tz, now) };
}

export function importVideoToRead(videoId: string, now = new Date()): StoryRecord {
	const video = currentVideo(videoId);
	if (!video) throw new Error(`unknown video ${videoId}`);
	const safeSlug = video.id
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-+|-+$/g, "");
	const storyId = `watch-${safeSlug}`;
	const existing = storyStore.get(storyId);
	if (existing) return existing;

	const sentences = video.segments.map((seg) => ({
		sk: seg.rendered ?? seg.sk,
		en: seg.en,
		tokens: seg.tokens,
	}));
	const newWords = video.preTeach.map((w) => ({
		lemma: w.lemma,
		gloss: w.gloss,
		...(w.slug ? { slug: w.slug } : {}),
	}));
	const story: StoryRecord = {
		id: storyId,
		lang: video.lang,
		series: video.channel ?? (isSpotifyId(video.id) ? "Spotify" : isTikTokId(video.id) ? "TikTok" : "Watch"),
		episode: 1,
		genre: "folk",
		title: video.title,
		recap: video.channel ? `${video.title} — ${video.channel}` : video.title,
		level: video.level,
		chapter: "watch",
		theme: isSpotifyId(video.id) ? "spotify" : "video",
		createdAt: now.toISOString(),
		sentences,
		newWords,
		questions: video.questions,
		coverage: video.coverage,
		wordCount: video.wordCount,
		drafts: 1,
		usage: video.usage,
	};
	storyStore.put(story);
	ensureReadmesOnce();
	return story;
}

// ─── The sentence step ──────────────────────────────────────────────────────

function sentenceSystem(name: string = activeLanguage().english): string {
	return `You check one ${name} sentence that a beginner wrote to use a given ${name} word. You answer with ONE JSON object and nothing else: {"ok": true, "corrected": "...", "why": "..."}.

Rules:
- ok is true when the sentence is correct, standard ${name} and uses the word in any form.
- Answer ok false only when you are sure the sentence is wrong or does not use the word. When you are unsure, answer ok true and say in "why" what to check.
- "corrected": the sentence with the smallest fix when ok is false; otherwise the sentence as written.
- "why": one plain English sentence for the learner, at most 25 words.
- Nothing outside the JSON.`;
}

interface SentenceAnswer {
	ok: boolean;
	corrected: string;
	why: string;
	/** Answered from a verdict kept before: no model call. */
	cached: boolean;
	xp: number;
}

/** A learner's sentence for one word of a video's sentence step. The
 *  program checks what it can see for certain first; the cheap slot judges
 *  the rest and every verdict is kept. The same sentence for the same word
 *  is answered from the kept verdict. XP the first time a word is accepted
 *  for a video. */
export async function checkSentence(
	input: { videoId: string; lemma: string; sentence: string; tz?: number },
	opts: { engine?: PiEngine; model?: string; now?: Date } = {},
): Promise<SentenceAnswer> {
	const video = videoStore.get(input.videoId);
	if (!video) throw new Error(`unknown video ${input.videoId}`);
	if (video.source.trackLang !== video.lang)
		throw new Error("This video's captions are not in the language you learn, so it has no sentence step.");
	const lemma = input.lemma.trim();
	const sentence = input.sentence.trim();
	const isWord =
		video.preTeach.some((w) => w.lemma === lemma) ||
		video.segments.some((s) => s.tokens.some((t) => t.lemma === lemma));
	if (!isWord) throw new Error(`"${lemma}" is not a word of this video`);
	if (!sentence || sentence.length > SENTENCE_MAX_CHARS)
		throw new Error(`Write one sentence, up to ${SENTENCE_MAX_CHARS} characters.`);
	const problems = sentenceProblems(sentence, lemma, activeProfile());
	if (problems.length) return { ok: false, corrected: sentence, why: problems[0]!, cached: false, xp: 0 };
	const earlier = videoStore.sentences().filter((s) => s.videoId === video.id && s.lemma === lemma);
	const same = earlier.find((s) => s.sentence === sentence);
	if (same) return { ok: same.ok, corrected: same.corrected, why: same.why, cached: true, xp: 0 };
	const resolved = opts.engine ? { engine: opts.engine, model: opts.model ?? "test" } : await loadStoryEngine();
	if (!resolved) throw new Error("No model is configured. Pick one in Settings → AI models.");
	const gloss =
		video.preTeach.find((w) => w.lemma === lemma)?.gloss ??
		video.segments.flatMap((s) => s.tokens).find((t) => t.lemma === lemma)?.gloss ??
		"";
	const usage: StoryUsage = { model: resolved.model, steps: [] };
	const text = await ask(
		resolved.engine,
		sentenceSystem(),
		`The word: "${lemma}" (dictionary form; meaning: ${gloss || "not given"}).\nThe sentence: ${JSON.stringify(sentence)}`,
		usage,
	).catch(rethrowModelError(resolved.model));
	const verdict = parseVerdict(text, sentence);
	if (!verdict) throw new Error("The check did not answer in the form it should. Try again.");
	const now = opts.now ?? new Date();
	const entry: SentenceCheckEntry = {
		videoId: video.id,
		lemma,
		sentence,
		ok: verdict.ok,
		corrected: verdict.corrected,
		why: verdict.why,
		model: resolved.model,
		at: now.toISOString(),
	};
	videoStore.appendSentence(entry);
	const xp = verdict.ok && !earlier.some((s) => s.ok) ? SENTENCE_XP : 0;
	if (xp) {
		const p = progressStore.read();
		const d = (p.days[dayKey(now, input.tz)] ??= { xp: 0, lessons: 0, reps: 0, reviews: 0 });
		d.xp += xp;
		p.xp += xp;
		progressStore.write(p);
	}
	return { ok: verdict.ok, corrected: verdict.corrected, why: verdict.why, cached: false, xp };
}
