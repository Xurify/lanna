// YouTube's Data API returns neither watch history nor recommendations; both were withdrawn in 2016.
// YouTube's automatic captions have no Slovak model, so a Slovak speaker's automatic track is labelled Polish or Czech.
// Van Zeeland & Schmitt (2013) found about 95% known words comfortable for listening; no upper bound was given.

import type { Cefr } from "./curriculum.ts";
import { LISTEN_FLOOR } from "./listen.ts";
import { coverageBand, decodeEntities, parseVideoUrl } from "./watch.ts";

export type CreatorFrom = "link" | "subscriptions" | "history" | "recommended" | "search" | "takeout";

export interface Creator {
	id: string;
	name: string;
	handle?: string;
	addedAt: string;
	from: CreatorFrom;
}

export type PickSource = "creator" | "subscriptions" | "history" | "recommended" | "search";

export type SkipReason = "no-captions" | "other-language" | "too-long" | "too-short" | "live" | "unavailable";

export interface ScannedVideo {
	id: string;
	title: string;
	channelId?: string;
	channel?: string;
	durationSec: number;
	publishedAt?: string;
	scannedAt: string;
	// On YouTube, the caption track 'sk' is made by people and 'sk:asr' is the automatic one.
	tracks: string[];
	spoken: "yes" | "no" | "unsure";
	titleShare?: number;
	skip?: SkipReason;
	trackLang?: string;
	captionKind?: "captions" | "auto-captions";
	coverage?: number;
	expected?: number;
	wordCount?: number;
	unknownCount?: number;
	level?: Cefr;
	measuredAt?: string;
	wordsPerMin?: number;
	sources: PickSource[];
	query?: string;
}

// YouTube makes a new upload's automatic captions hours after it is published.
const CAPTIONS_WAIT_MS = 3 * 86_400_000;

export function awaitingCaptions(v: Pick<ScannedVideo, "skip" | "publishedAt" | "scannedAt">, now: Date): boolean {
	if (v.skip !== "no-captions") return false;
	const age = now.getTime() - Date.parse(v.publishedAt ?? v.scannedAt);
	return age >= 0 && age < CAPTIONS_WAIT_MS;
}

export function splitChannelInputs(text: string): string[] {
	return [...new Set(text.split(/[\s,;]+/).filter(Boolean))];
}

export interface FoundVideo {
	id: string;
	title: string;
	channel?: string;
	channelId?: string;
	durationSec?: number;
	at?: string;
}

export interface FoundChannel {
	id: string;
	name: string;
	handle?: string;
	avatar?: string;
}

const CHANNEL_ID = /^UC[A-Za-z0-9_-]{22}$/;

export function isChannelId(id: string): boolean {
	return CHANNEL_ID.test(id);
}

export function channelUrl(c: { id: string; handle?: string }): string {
	return c.handle ? `https://www.youtube.com/${c.handle}` : `https://www.youtube.com/channel/${c.id}`;
}

type ChannelInput =
	| { kind: "channel"; id: string }
	| { kind: "page"; url: string; handle?: string }
	| { kind: "video"; id: string };

export function parseChannelInput(input: string): ChannelInput | null {
	const s = input.trim();
	if (!s) return null;
	if (CHANNEL_ID.test(s)) return { kind: "channel", id: s };
	if (/^@[\p{L}\p{N}._-]{2,100}$/u.test(s)) return { kind: "page", url: `https://www.youtube.com/${s}`, handle: s };
	const video = parseVideoUrl(s);
	if (video && !/^[A-Za-z0-9_-]{11}$/.test(s)) return { kind: "video", id: video };
	let u: URL;
	try {
		u = new URL(/^[a-z]+:\/\//i.test(s) ? s : `https://${s}`);
	} catch {
		return null;
	}
	const host = u.hostname.toLowerCase().replace(/^(www|m)\./, "");
	if (host !== "youtube.com") return null;
	const parts = u.pathname
		.split("/")
		.filter(Boolean)
		.map((p) => decodeURIComponent(p));
	if (parts[0] === "channel" && parts[1] && CHANNEL_ID.test(parts[1])) return { kind: "channel", id: parts[1] };
	if (parts[0]?.startsWith("@"))
		return {
			kind: "page",
			url: `https://www.youtube.com/${encodeURIComponent(parts[0]).replace(/^%40/, "@")}`,
			handle: parts[0],
		};
	if ((parts[0] === "c" || parts[0] === "user") && parts[1])
		return { kind: "page", url: `https://www.youtube.com/${parts[0]}/${encodeURIComponent(parts[1])}` };
	return null;
}

// YouTube's channel Atom feed lists the newest 15 uploads and needs no API key.
export function parseChannelFeed(xml: string): { channel: FoundChannel | null; videos: FoundVideo[] } {
	const tag = (src: string, name: string) => {
		const m = new RegExp(`<${name}>([\\s\\S]*?)</${name}>`).exec(src);
		return m ? decodeEntities(m[1]!.trim()) : undefined;
	};
	const head = xml.split("<entry>")[0] ?? "";
	const rawId = tag(head, "yt:channelId");
	const id = rawId ? (rawId.startsWith("UC") ? rawId : `UC${rawId}`) : undefined;
	const name = tag(head, "title");
	const videos: FoundVideo[] = [];
	for (const m of xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)) {
		const e = m[1]!;
		const vid = tag(e, "yt:videoId");
		if (!vid || !/^[A-Za-z0-9_-]{11}$/.test(vid)) continue;
		const author = /<author>\s*<name>([\s\S]*?)<\/name>/.exec(e)?.[1];
		const channelId = tag(e, "yt:channelId");
		// YouTube serves Shorts at /shorts/<id> links.
		if (/href="https:\/\/www\.youtube\.com\/shorts\//.test(e)) continue;
		videos.push({
			id: vid,
			title: tag(e, "title") ?? vid,
			...(author ? { channel: decodeEntities(author.trim()) } : {}),
			...(channelId && CHANNEL_ID.test(channelId) ? { channelId } : id ? { channelId: id } : {}),
			...(tag(e, "published") ? { at: tag(e, "published") } : {}),
		});
	}
	return { channel: id && CHANNEL_ID.test(id) && name ? { id, name } : null, videos };
}

type Json = Record<string, unknown>;
const isObj = (v: unknown): v is Json => !!v && typeof v === "object" && !Array.isArray(v);

// YouTube's page data holds text as simpleText, as runs, or in a view model's content.
function textOf(v: unknown): string | undefined {
	if (typeof v === "string") return v;
	if (!isObj(v)) return undefined;
	if (typeof v.simpleText === "string") return v.simpleText;
	if (typeof v.content === "string") return v.content;
	if (Array.isArray(v.runs)) return v.runs.map((r) => (isObj(r) && typeof r.text === "string" ? r.text : "")).join("");
	return undefined;
}

function channelIdIn(v: unknown, depth = 0): string | undefined {
	if (depth > 14 || !v || typeof v !== "object") return undefined;
	if (Array.isArray(v)) {
		for (const x of v) {
			const got = channelIdIn(x, depth + 1);
			if (got) return got;
		}
		return undefined;
	}
	const b = (v as Json).browseId;
	if (typeof b === "string" && CHANNEL_ID.test(b)) return b;
	for (const x of Object.values(v)) {
		const got = channelIdIn(x, depth + 1);
		if (got) return got;
	}
	return undefined;
}

function clockIn(v: unknown, depth = 0): number | undefined {
	if (depth > 14 || v === null || v === undefined) return undefined;
	if (typeof v === "string") return /^\d{1,2}(:\d{2}){1,2}$/.test(v.trim()) ? parseClock(v) : undefined;
	if (typeof v !== "object") return undefined;
	for (const x of Array.isArray(v) ? v : Object.values(v)) {
		const got = clockIn(x, depth + 1);
		if (got !== undefined) return got;
	}
	return undefined;
}

function parseClock(s: string): number | undefined {
	const parts = s.trim().split(":").map(Number);
	if (parts.length < 2 || parts.some((n) => !Number.isFinite(n))) return undefined;
	return parts.reduce((sum, n) => sum * 60 + n, 0);
}

// YouTube has used several video renderer names for a list item, old and new.
const VIDEO_RENDERERS = new Set([
	"videoRenderer",
	"gridVideoRenderer",
	"compactVideoRenderer",
	"playlistVideoRenderer",
	"videoWithContextRenderer",
	"playlistPanelVideoRenderer",
]);

function fromRenderer(v: Json): FoundVideo | null {
	const id = v.videoId;
	if (typeof id !== "string" || !/^[A-Za-z0-9_-]{11}$/.test(id)) return null;
	const title = textOf(v.title) ?? textOf(v.headline);
	if (!title) return null;
	const owner = v.ownerText ?? v.shortBylineText ?? v.longBylineText;
	const channel = textOf(owner);
	const channelId = channelIdIn(owner);
	const durationSec =
		typeof v.lengthSeconds === "string" || typeof v.lengthSeconds === "number"
			? Number(v.lengthSeconds)
			: textOf(v.lengthText)
				? parseClock(textOf(v.lengthText)!)
				: undefined;
	return {
		id,
		title,
		...(channel ? { channel } : {}),
		...(channelId ? { channelId } : {}),
		...(durationSec ? { durationSec } : {}),
	};
}

function fromLockup(v: Json): FoundVideo | null {
	if (
		v.contentType !== "LOCKUP_CONTENT_TYPE_VIDEO" ||
		typeof v.contentId !== "string" ||
		!/^[A-Za-z0-9_-]{11}$/.test(v.contentId)
	)
		return null;
	const meta =
		isObj(v.metadata) && isObj(v.metadata.lockupMetadataViewModel) ? v.metadata.lockupMetadataViewModel : null;
	const title = textOf(meta?.title);
	if (!title) return null;
	const rows = (
		isObj(meta?.metadata) &&
		isObj(meta.metadata.contentMetadataViewModel) &&
		Array.isArray(meta.metadata.contentMetadataViewModel.metadataRows)
			? meta.metadata.contentMetadataViewModel.metadataRows
			: []
	) as Json[];
	const firstPart = Array.isArray(rows[0]?.metadataParts) ? (rows[0]!.metadataParts as Json[])[0] : undefined;
	const channel = textOf(firstPart?.text);
	const channelId = channelIdIn(meta);
	const durationSec = clockIn(v.contentImage);
	return {
		id: v.contentId,
		title,
		...(channel ? { channel } : {}),
		...(channelId ? { channelId } : {}),
		...(durationSec ? { durationSec } : {}),
	};
}

export function extractVideos(data: unknown): FoundVideo[] {
	const out = new Map<string, FoundVideo>();
	const walk = (v: unknown, depth: number) => {
		if (depth > 60 || !v || typeof v !== "object") return;
		if (Array.isArray(v)) {
			for (const x of v) walk(x, depth + 1);
			return;
		}
		for (const [k, x] of Object.entries(v)) {
			if (/^(reelItemRenderer|shortsLockupViewModel|reelShelfRenderer)$/.test(k)) continue;
			if (isObj(x)) {
				const found = VIDEO_RENDERERS.has(k) ? fromRenderer(x) : k === "lockupViewModel" ? fromLockup(x) : null;
				if (found) {
					if (!out.has(found.id)) out.set(found.id, found);
					continue;
				}
			}
			walk(x, depth + 1);
		}
	};
	walk(data, 0);
	return [...out.values()];
}

export interface YouTubeAccount {
	name?: string;
	handle?: string;
	photo?: string;
}

function accountImage(thumbnails: unknown): string | undefined {
	const yt = channelImage(thumbnails);
	if (yt) return yt;
	const list =
		isObj(thumbnails) && Array.isArray(thumbnails.thumbnails)
			? thumbnails.thumbnails
			: Array.isArray(thumbnails)
				? thumbnails
				: [];
	let best: { url: string; width: number } | undefined;
	for (const t of list) {
		if (!isObj(t) || typeof t.url !== "string") continue;
		const width = typeof t.width === "number" ? t.width : 0;
		if (!best || width >= best.width) best = { url: t.url, width };
	}
	if (!best) return undefined;
	let url: URL;
	try {
		url = new URL(best.url.startsWith("//") ? `https:${best.url}` : best.url);
	} catch {
		return undefined;
	}
	if (url.protocol !== "https:" || !/^lh[0-9]\.googleusercontent\.com$/.test(url.hostname)) return undefined;
	return `${url.origin}${url.pathname.split("=")[0]}=s96-c`;
}

const HANDLE = /^@[\p{L}\p{N}._-]{2,100}$/u;

// YouTube's getAccountSwitcherEndpoint answers with a )]}' line, then JSON with one accountItem per account.
// The current account is marked isSelected.
export function accountFromSwitcher(text: string): YouTubeAccount | null {
	const body = text.replace(/^\)\]\}'\s*/, "").trim();
	let data: unknown;
	try {
		data = JSON.parse(body.slice(body.indexOf("{")));
	} catch {
		return null;
	}
	const items: Json[] = [];
	const walk = (v: unknown, depth: number) => {
		if (depth > 40 || !v || typeof v !== "object") return;
		if (Array.isArray(v)) {
			for (const x of v) walk(x, depth + 1);
			return;
		}
		for (const [k, x] of Object.entries(v)) {
			if (k === "accountItem" && isObj(x)) items.push(x);
			else walk(x, depth + 1);
		}
	};
	walk(data, 0);
	const item = items.find((i) => i.isSelected === true) ?? items[0];
	if (!item) return null;
	const name = textOf(item.accountName)?.trim().slice(0, 100);
	const handle = textOf(item.channelHandle)?.trim();
	const photo = accountImage(item.accountPhoto);
	if (!name && !photo) return null;
	return {
		...(name ? { name } : {}),
		...(handle && HANDLE.test(handle) ? { handle } : {}),
		...(photo ? { photo } : {}),
	};
}

export function accountFromPage(data: unknown): YouTubeAccount | null {
	let photo: string | undefined;
	const walk = (v: unknown, depth: number) => {
		if (photo || depth > 30 || !v || typeof v !== "object") return;
		if (Array.isArray(v)) {
			for (const x of v) walk(x, depth + 1);
			return;
		}
		for (const [k, x] of Object.entries(v)) {
			if (k === "topbarMenuButtonRenderer" && isObj(x) && x.avatar) {
				photo = accountImage(x.avatar);
				if (photo) return;
			}
			walk(x, depth + 1);
		}
	};
	walk(data, 0);
	return photo ? { photo } : null;
}

export function channelImage(thumbnails: unknown): string | undefined {
	const list =
		isObj(thumbnails) && Array.isArray(thumbnails.thumbnails)
			? thumbnails.thumbnails
			: Array.isArray(thumbnails)
				? thumbnails
				: [];
	let best: { url: string; width: number } | undefined;
	for (const t of list) {
		if (!isObj(t) || typeof t.url !== "string") continue;
		const width = typeof t.width === "number" ? t.width : 0;
		if (!best || width >= best.width) best = { url: t.url, width };
	}
	if (!best) return undefined;
	let url: URL;
	try {
		url = new URL(best.url.startsWith("//") ? `https:${best.url}` : best.url);
	} catch {
		return undefined;
	}
	if (url.protocol !== "https:" || !/^yt[34]\.(ggpht|googleusercontent)\.com$/.test(url.hostname)) return undefined;
	// The picture's own size and crop come after the "=".
	return `${url.origin}${url.pathname.split("=")[0]}=s96-c-k-c0x00ffffff-no-rj`;
}

export function extractChannels(data: unknown): FoundChannel[] {
	const out = new Map<string, FoundChannel>();
	const walk = (v: unknown, depth: number) => {
		if (depth > 60 || !v || typeof v !== "object") return;
		if (Array.isArray(v)) {
			for (const x of v) walk(x, depth + 1);
			return;
		}
		for (const [k, x] of Object.entries(v)) {
			if (
				(k === "channelRenderer" || k === "gridChannelRenderer") &&
				isObj(x) &&
				typeof x.channelId === "string" &&
				CHANNEL_ID.test(x.channelId)
			) {
				const name = textOf(x.title);
				const handle = textOf(x.subscriberCountText)?.trim();
				const avatar = channelImage(x.thumbnail);
				if (name && !out.has(x.channelId))
					out.set(x.channelId, {
						id: x.channelId,
						name,
						...(handle?.startsWith("@") ? { handle } : {}),
						...(avatar ? { avatar } : {}),
					});
				continue;
			}
			walk(x, depth + 1);
		}
	};
	walk(data, 0);
	return [...out.values()];
}

const WATCHED_PREFIX =
	/^(Watched|Pozreli ste si|Zhlédnuto|Vaadatud|Просмотрено:?|Viděli jste|Obejrzano:?|Angesehen:?|Vous avez regardé)\s+/i;

export function parseTakeoutHistory(text: string): FoundVideo[] {
	const s = text.trim();
	const out: FoundVideo[] = [];
	const seen = new Set<string>();
	const push = (v: FoundVideo) => {
		if (seen.has(v.id)) return;
		seen.add(v.id);
		out.push(v);
	};
	if (s.startsWith("[")) {
		let items: unknown;
		try {
			items = JSON.parse(s);
		} catch {
			return [];
		}
		if (!Array.isArray(items)) return [];
		for (const raw of items) {
			if (!isObj(raw) || typeof raw.titleUrl !== "string") continue;
			if (
				Array.isArray(raw.details) &&
				raw.details.some((d) => isObj(d) && typeof d.name === "string" && /Google Ads/i.test(d.name))
			)
				continue;
			const id = parseVideoUrl(raw.titleUrl);
			if (!id) continue;
			const sub = Array.isArray(raw.subtitles) && isObj(raw.subtitles[0]) ? raw.subtitles[0] : null;
			const channelId =
				typeof sub?.url === "string" ? /\/channel\/(UC[A-Za-z0-9_-]{22})/.exec(sub.url)?.[1] : undefined;
			push({
				id,
				title: typeof raw.title === "string" ? raw.title.replace(WATCHED_PREFIX, "") : id,
				...(typeof sub?.name === "string" ? { channel: sub.name } : {}),
				...(channelId ? { channelId } : {}),
				...(typeof raw.time === "string" ? { at: raw.time } : {}),
			});
		}
		return out;
	}
	for (const cell of s.split(/class="outer-cell/).slice(1)) {
		if (/Google Ads/i.test(cell)) continue;
		const video = /<a href="(https:\/\/www\.youtube\.com\/watch\?v=[^"]+)">([\s\S]*?)<\/a>/.exec(cell);
		if (!video) continue;
		const id = parseVideoUrl(decodeEntities(video[1]!));
		if (!id) continue;
		const channel = /<a href="https:\/\/www\.youtube\.com\/channel\/(UC[A-Za-z0-9_-]{22})">([\s\S]*?)<\/a>/.exec(cell);
		push({
			id,
			title: decodeEntities(video[2]!.replace(/<[^>]+>/g, "")).trim() || id,
			...(channel ? { channelId: channel[1]!, channel: decodeEntities(channel[2]!).trim() } : {}),
		});
	}
	return out;
}

function csvFields(line: string): string[] {
	const out: string[] = [];
	let cur = "";
	let quoted = false;
	for (let i = 0; i < line.length; i++) {
		const ch = line[i]!;
		if (quoted) {
			if (ch === '"' && line[i + 1] === '"') {
				cur += '"';
				i++;
			} else if (ch === '"') quoted = false;
			else cur += ch;
		} else if (ch === '"') quoted = true;
		else if (ch === ",") {
			out.push(cur);
			cur = "";
		} else cur += ch;
	}
	out.push(cur);
	return out.map((f) => f.trim());
}

export function parseTakeoutSubscriptions(text: string): FoundChannel[] {
	const out = new Map<string, FoundChannel>();
	for (const line of text.split(/\r?\n/)) {
		const f = csvFields(line);
		const id = f.find((x) => CHANNEL_ID.test(x));
		if (!id) continue;
		const name = f.filter((x) => x && x !== id && !/^https?:\/\//.test(x)).at(-1);
		if (name && !out.has(id)) out.set(id, { id, name });
	}
	return [...out.values()];
}

export function takeoutKind(text: string): "history" | "subscriptions" | null {
	const head = text.slice(0, 20_000);
	if (/youtube\.com\/watch\?v=/.test(head) && (/"titleUrl"/.test(head) || /outer-cell/.test(head))) return "history";
	if (/UC[A-Za-z0-9_-]{22}/.test(head) && /,/.test(head) && !/<html/i.test(head)) return "subscriptions";
	return null;
}

const TRANSLATED_SET = 5;

// YouTube machine-translates speech into twenty languages, so an English video can have a Russian automatic track.
// The automatic track is sometimes missing or labelled with a neighbor's language.
export function judgeSpoken(input: {
	tracks: readonly string[];
	lang: string;
	fallbacks?: readonly string[];
	titleShare?: number;
	titleWords?: number;
}): "yes" | "no" | "unsure" {
	const own = new Set([input.lang, ...(input.fallbacks ?? [])]);
	const asr = input.tracks.filter((t) => t.endsWith(":asr")).map((t) => t.split(":")[0]!.split("-")[0]!);
	if (asr.length < TRANSLATED_SET && asr.some((l) => own.has(l))) return "yes";
	if (input.titleShare === undefined || (input.titleWords ?? 0) < 3) return "unsure";
	if (input.titleShare <= 0.2) return "no";
	const uploaded = input.tracks.filter((t) => !t.endsWith(":asr")).length;
	if (input.titleShare >= 0.5 && uploaded < TRANSLATED_SET) return "yes";
	return "unsure";
}

export function rejudgeSpoken(v: ScannedVideo): ScannedVideo {
	if (
		v.spoken !== "yes" ||
		v.titleShare === undefined ||
		v.tracks.filter((t) => t.endsWith(":asr")).length < TRANSLATED_SET
	)
		return v;
	const spoken = judgeSpoken({ tracks: v.tracks, lang: v.trackLang ?? "", titleShare: v.titleShare, titleWords: 3 });
	return spoken === v.spoken ? v : { ...v, spoken };
}

export const SPARSE_SPEECH_WPM = 30;

export function trackTags(tracks: readonly { languageCode: string; kind?: string }[]): string[] {
	return [
		...new Set(tracks.map((t) => `${t.languageCode.toLowerCase().split("-")[0]}${t.kind === "asr" ? ":asr" : ""}`)),
	];
}

export interface PickedVideo extends ScannedVideo {
	avatar?: string;
	score: number;
	band: string;
}

export const MIN_PICK_SEC = 60;

function compareIsoDesc(left?: string, right?: string): number {
	const leftValue = left ?? "";
	const rightValue = right ?? "";
	return rightValue === leftValue ? 0 : rightValue > leftValue ? 1 : -1;
}

function pickScore(video: ScannedVideo, nowMs: number = Date.now()): number {
	let fit: number;
	if (video.coverage === undefined) fit = 0.4;
	else if (video.coverage >= 0.98) fit = 0.9;
	else if (video.coverage >= LISTEN_FLOOR) fit = 1;
	else if (video.coverage >= 0.88) fit = 0.75;
	else if (video.coverage >= 0.8) fit = 0.35;
	else fit = 0.02 + 0.06 * (video.coverage / 0.8);
	let score = fit;
	if (video.spoken === "unsure") score *= 0.7;
	if (video.wordsPerMin !== undefined)
		score *= video.wordsPerMin < SPARSE_SPEECH_WPM ? 0.3 : video.wordsPerMin < 50 ? 0.85 : 1;
	if (video.captionKind === "auto-captions") score *= 0.85;
	if (video.durationSec > 25 * 60) score *= 0.8;
	else if (video.durationSec < 2 * 60) score *= 0.85;
	if (video.sources.includes("creator")) score *= 1.1;
	if (video.publishedAt) {
		const days = (nowMs - Date.parse(video.publishedAt)) / 86_400_000;
		if (Number.isFinite(days) && days >= 0) score += 0.1 * Math.exp(-days / 30);
	}
	return Math.round(score * 1000) / 1000;
}

function pickable(video: ScannedVideo): boolean {
	return !video.skip && video.spoken !== "no" && !!video.trackLang;
}

export function rankPicks(
	videos: readonly ScannedVideo[],
	opts: { exclude?: ReadonlySet<string>; now?: Date } = {},
): PickedVideo[] {
	const nowMs = opts.now ? opts.now.getTime() : Date.now();
	const exclude = opts.exclude;
	const ranked: PickedVideo[] = [];
	for (const video of videos) {
		if (!pickable(video) || exclude?.has(video.id)) continue;
		ranked.push({
			...video,
			score: pickScore(video, nowMs),
			band: video.coverage === undefined ? "unmeasured" : coverageBand(video.coverage).band,
		});
	}
	ranked.sort((left, right) => right.score - left.score || compareIsoDesc(left.publishedAt, right.publishedAt));
	return ranked;
}

const AGO = /(\d+)\s+(second|minute|hour|day|week|month|year)s?\s+ago/i;
const AGO_UNITS: Record<string, number> = {
	second: 1 / 86_400,
	minute: 1 / 1_440,
	hour: 1 / 24,
	day: 1,
	week: 7,
	month: 30,
	year: 365,
};

// YouTube writes relative dates in English, such as '3 weeks ago' or 'Streamed 2 days ago'.
export function agoToIso(text: string, now: Date): string | undefined {
	const m = AGO.exec(text);
	if (!m) return undefined;
	const days = Number(m[1]) * AGO_UNITS[m[2]!.toLowerCase()]!;
	return new Date(now.getTime() - days * 86_400_000).toISOString();
}

export function publishedTimes(data: unknown): Map<string, string> {
	const out = new Map<string, string>();
	const walk = (v: unknown, depth: number) => {
		if (depth > 60 || !v || typeof v !== "object") return;
		if (Array.isArray(v)) {
			for (const x of v) walk(x, depth + 1);
			return;
		}
		const o = v as Json;
		if (typeof o.videoId === "string" && o.publishedTimeText !== undefined) {
			const t = textOf(o.publishedTimeText);
			if (t && !out.has(o.videoId)) out.set(o.videoId, t);
		}
		// YouTube's lockup view model keeps the upload date in its metadata row texts.
		if (o.contentType === "LOCKUP_CONTENT_TYPE_VIDEO" && typeof o.contentId === "string" && !out.has(o.contentId)) {
			const t = firstAgo(o.metadata, 0);
			if (t) out.set(o.contentId, t);
		}
		for (const x of Object.values(o)) walk(x, depth + 1);
	};
	walk(data, 0);
	return out;
}

function firstAgo(v: unknown, depth: number): string | undefined {
	if (depth > 12 || !v || typeof v !== "object") return undefined;
	for (const x of Array.isArray(v) ? v : Object.values(v)) {
		if (typeof x === "string" && AGO.test(x)) return x;
		const found = firstAgo(x, depth + 1);
		if (found) return found;
	}
	return undefined;
}

export type CreatorVideoStatus = "offered" | "in-library" | "dismissed" | SkipReason | "not-in-language";

export interface CreatorVideo extends PickedVideo {
	status: CreatorVideoStatus;
}

export function creatorVideoRows(
	videos: readonly ScannedVideo[],
	opts: { library: ReadonlySet<string>; dismissed: ReadonlySet<string>; now?: Date },
): CreatorVideo[] {
	const nowMs = opts.now ? opts.now.getTime() : Date.now();
	return videos.map((video) => {
		const status: CreatorVideoStatus = opts.library.has(video.id)
			? "in-library"
			: opts.dismissed.has(video.id)
				? "dismissed"
				: video.skip
					? video.skip
					: video.spoken === "no" || !video.trackLang
						? "not-in-language"
						: "offered";
		const offered = status === "offered";
		return {
			...video,
			status,
			score: offered ? pickScore(video, nowMs) : 0,
			band: video.coverage === undefined ? "unmeasured" : coverageBand(video.coverage).band,
		};
	});
}

export function sortCreatorVideos(rows: readonly CreatorVideo[], by: "best" | "newest"): CreatorVideo[] {
	const newest = (left: CreatorVideo, right: CreatorVideo) => compareIsoDesc(left.publishedAt, right.publishedAt);
	return [...rows].sort(by === "newest" ? newest : (left, right) => right.score - left.score || newest(left, right));
}

export interface CreatorSuggestion extends FoundChannel {
	videos: number;
	from: PickSource[];
	subscribed: boolean;
}

export function suggestCreators(
	videos: readonly ScannedVideo[],
	saved: ReadonlySet<string>,
	subscriptions: readonly FoundChannel[] = [],
): CreatorSuggestion[] {
	const subs = new Map(subscriptions.map((c) => [c.id, c]));
	const by = new Map<string, CreatorSuggestion>();
	for (const v of videos) {
		if (!v.channelId || saved.has(v.channelId) || v.spoken !== "yes" || !v.trackLang || v.skip) continue;
		if (v.wordsPerMin !== undefined && v.wordsPerMin < SPARSE_SPEECH_WPM) continue;
		const c = by.get(v.channelId) ?? {
			id: v.channelId,
			name: v.channel ?? subs.get(v.channelId)?.name ?? v.channelId,
			videos: 0,
			from: [],
			subscribed: subs.has(v.channelId),
			...(subs.get(v.channelId)?.avatar ? { avatar: subs.get(v.channelId)!.avatar } : {}),
		};
		c.videos++;
		for (const s of v.sources) if (s !== "creator" && !c.from.includes(s)) c.from.push(s);
		by.set(v.channelId, c);
	}
	return [...by.values()].sort(
		(a, b) => Number(b.subscribed) - Number(a.subscribed) || b.videos - a.videos || a.name.localeCompare(b.name),
	);
}

export type YouTubeListName = "history" | "recommended" | "subscriptions";

export interface DiscoverStateView {
	creators: Array<
		Creator & {
			picks: number;
			avatar?: string;
			videos: PickedVideo[];
			tooLong: number;
			awaitingCaptions: number;
		}
	>;
	picks: PickedVideo[];
	suggestions: CreatorSuggestion[];
	keepReady: boolean;
	refreshedAt?: string;
	refresh: { running: boolean; step?: string; done: number; total: number; error?: string; finishedAt?: string };
	youtube: Partial<Record<YouTubeListName, { at: string; via: "account" | "takeout"; count: number }>>;
	youtubeAccount?: YouTubeAccount & { at: string };
	searches: string[];
	canSearch: boolean;
	checked: number;
	offered: number;
}
