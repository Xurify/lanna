import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { PATHS } from "../../config.ts";
import { processWide } from "../core/process-wide.ts";
import type { TranscriptionEngineId } from "../core/settings.ts";
import { parseCaptions, cuesToJson3, videoUrl, type CaptionCue, type PrepareStage } from "../core/watch.ts";
import { settingsStore } from "../store/settings.ts";
import { recordVoiceUsage } from "./voice-usage.ts";
import { keyValue, redactSecrets } from "./keys.ts";
import { type VideoMeta, type FetchedCaptions, notThisLanguage } from "./watch-tracks.ts";
import { ytDlpProxyArgs } from "./youtube-proxy.ts";

const run = promisify(execFile);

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
			} catch {}
			continue;
		}
		for (const dir of searchDirs) {
			if (!dir) continue;
			const file = path.join(/*turbopackIgnore: true*/ dir, c);
			try {
				if (fs.statSync(file).isFile()) return file;
			} catch {}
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
			} catch {}
		}
	}
	return null;
}

const hasTranscriptionKey = () => !!keyValue("DEEPGRAM_API_KEY") || !!keyValue("ELEVENLABS_API_KEY");

export async function canTranscribeAudio(): Promise<boolean> {
	if (ytDlpPath() === null) return false;
	return hasTranscriptionKey() || checkFasterWhisper();
}

export function canTranscribeAudioNow(): boolean {
	if (ytDlpPath() === null) return false;
	if (hasTranscriptionKey()) return true;
	void checkFasterWhisper();
	return fasterWhisper.found === true;
}

export function warmTranscriptionCheck(): void {
	void canTranscribeAudio();
}

export function ytDlpCaptionArgs(
	id: string,
	langs: readonly string[],
	outputTemplate: string,
	env: Record<string, string | undefined> = process.env,
): string[] {
	const subLangs = langs.map((lang) => `${lang},${lang}-orig,${lang}.*`).join(",");
	return [
		...ytDlpProxyArgs(env),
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
		outputTemplate,
		videoUrl(id),
	];
}

export function ytDlpAudioArgs(
	id: string,
	outputTemplate: string,
	env: Record<string, string | undefined> = process.env,
): string[] {
	return [
		...ytDlpProxyArgs(env),
		"-x",
		"--audio-format",
		"mp3",
		"--audio-quality",
		"6",
		"--no-warnings",
		"--no-playlist",
		"--print-json",
		"-o",
		outputTemplate,
		videoUrl(id),
	];
}

export function ytDlpTikTokArgs(id: string, outputTemplate: string, knownHandle?: string): string[] {
	return [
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
		outputTemplate,
		videoUrl(id, knownHandle),
	];
}

export async function captionsViaYtDlp(
	id: string,
	langs: readonly string[],
	signal?: AbortSignal,
): Promise<FetchedCaptions | null> {
	const bin = ytDlpPath();
	if (!bin) return null;
	const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), "lanna-captions-"));
	try {
		const { stdout } = await run(bin, ytDlpCaptionArgs(id, langs, path.join(dir, "%(id)s.%(ext)s")), {
			timeout: 120_000,
			maxBuffer: 64 * 1024 * 1024,
			signal,
			windowsHide: true,
			env: subprocessEnv(),
		});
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

export async function captionsForSpotify(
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

// TikTok offers no caption track that yt-dlp can read for most videos.
export async function captionsForTikTok(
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
		const { stdout } = await run(bin, ytDlpTikTokArgs(id, path.join(dir, "clip.%(ext)s"), knownHandle), {
			timeout: 300_000,
			maxBuffer: 64 * 1024 * 1024,
			signal,
			windowsHide: true,
			env: subprocessEnv(),
		});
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

export async function captionsViaAudioTranscription(
	id: string,
	meta: VideoMeta | null,
	accepted: readonly string[],
	signal?: AbortSignal,
): Promise<FetchedCaptions | null> {
	const bin = ytDlpPath();
	if (!bin || !(await canTranscribeAudio())) return null;
	const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), "lanna-audio-"));
	try {
		const { stdout } = await run(bin, ytDlpAudioArgs(id, path.join(dir, "%(id)s.%(ext)s")), {
			timeout: 300_000,
			maxBuffer: 64 * 1024 * 1024,
			signal,
			windowsHide: true,
			env: subprocessEnv(),
		});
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
