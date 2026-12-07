import { captionLanguageName } from "../core/language.ts";
import {
	isSpotifyId,
	isTikTokId,
	isYouTubeCaptionUrl,
	parseCaptions,
	type CaptionCue,
	type PrepareStage,
} from "../core/watch.ts";
import {
	captionLangs,
	type CaptionTrack,
	type VideoMeta,
	type FetchedCaptions,
	NoCaptionsError,
	elsewhereProfile,
} from "./watch-tracks.ts";
import {
	canTranscribeAudio,
	captionsViaYtDlp,
	captionsForSpotify,
	captionsForTikTok,
	captionsViaAudioTranscription,
} from "./watch-transcribe.ts";

const UA =
	"Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36";
const ANDROID_VERSION = "20.10.38";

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
