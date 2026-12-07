import * as fs from "node:fs";
import * as path from "node:path";
import * as zlib from "node:zlib";
import { PATHS } from "../../config.ts";
import { foldDiacritics } from "../core/language.ts";
import { processWide } from "../core/process-wide.ts";
import { audioKey, findAudioClip, storeAudioClip } from "../store/corpus.ts";

const WIKI_VOICE = "slovak-wiki";
const WIKI_FETCH_TIMEOUT_MS = 6_000;
const WIKI_FAILURE_COOLDOWN_MS = 30_000;

interface WikiClipRef {
	kind: string;
	hash: string;
}

interface WikiAudio {
	base: string;
	clips: Record<string, WikiClipRef>;
	folded: Map<string, WikiClipRef | null> | null;
}

export interface WikiClipResult {
	file: string;
	bytes: number;
	key: string;
}

const loaded = processWide("wikiAudio", () => new Map<string, WikiAudio | null>());
const inFlight = processWide("wikiAudio.inFlight", () => new Map<string, Promise<WikiClipResult | null>>());
const cooldown = processWide("wikiAudio.cooldown", () => ({ until: 0 }));

export function resetWikiAudioCooldown(): void {
	cooldown.until = 0;
}

interface RawWikiAudio {
	base: string;
	clips?: Record<string, WikiClipRef>;
	e?: Record<string, string>;
	l?: Record<string, string>;
}

function readWikiAudioJson(profile: string): RawWikiAudio {
	const plainPath = path.join(PATHS.curriculum, profile, "wiki-audio.json");
	if (fs.existsSync(plainPath)) {
		return JSON.parse(fs.readFileSync(plainPath, "utf-8")) as RawWikiAudio;
	}
	const brotliPath = `${plainPath}.br`;
	if (fs.existsSync(brotliPath)) {
		return JSON.parse(zlib.brotliDecompressSync(fs.readFileSync(brotliPath)).toString("utf-8")) as RawWikiAudio;
	}
	const gzipPath = `${plainPath}.gz`;
	return JSON.parse(zlib.gunzipSync(fs.readFileSync(gzipPath)).toString("utf-8")) as RawWikiAudio;
}

function expandWikiClips(raw: RawWikiAudio): Record<string, WikiClipRef> {
	if (raw.clips) return raw.clips;
	const clips: Record<string, WikiClipRef> = {};
	for (const [text, hash] of Object.entries(raw.e ?? {})) {
		clips[text] = { kind: "example", hash };
	}
	for (const [text, hash] of Object.entries(raw.l ?? {})) {
		clips[text] = { kind: "lemma", hash };
	}
	return clips;
}

function load(profile: string): WikiAudio | null {
	if (loaded.has(profile)) return loaded.get(profile)!;
	let wiki: WikiAudio | null = null;
	try {
		const raw = readWikiAudioJson(profile);
		wiki = { base: raw.base, clips: expandWikiClips(raw), folded: null };
	} catch {
		wiki = null;
	}
	loaded.set(profile, wiki);
	return wiki;
}

function foldedIndex(wiki: WikiAudio): Map<string, WikiClipRef | null> {
	if (!wiki.folded) {
		const folded = new Map<string, WikiClipRef | null>();
		for (const [text, clip] of Object.entries(wiki.clips)) {
			const key = foldDiacritics(text).toLowerCase();
			folded.set(key, folded.has(key) ? null : clip);
		}
		wiki.folded = folded;
	}
	return wiki.folded;
}

function find(wiki: WikiAudio, text: string): WikiClipRef | null {
	const normalized = text.normalize("NFC").trim();
	const exact = Object.hasOwn(wiki.clips, normalized) ? wiki.clips[normalized] : undefined;
	if (exact || !/\s/.test(normalized)) return exact ?? null;
	return foldedIndex(wiki).get(foldDiacritics(normalized).toLowerCase()) ?? null;
}

function wikiAudioKey(lang: string, text: string): string {
	return audioKey(lang, WIKI_VOICE, text);
}

export async function wikiClip(profile: string, lang: string, text: string): Promise<WikiClipResult | null> {
	const wiki = load(profile);
	if (!wiki) return null;
	const key = wikiAudioKey(lang, text);
	const hit = findAudioClip(key);
	if (hit) return { file: hit.absolute, bytes: hit.bytes, key };
	if (cooldown.until > Date.now()) return null;
	const clip = find(wiki, text);
	if (!clip) return null;
	const pending = inFlight.get(key);
	if (pending) return pending;
	const download = (async (): Promise<WikiClipResult | null> => {
		try {
			const response = await fetch(`${wiki.base}/${clip.kind}/${clip.hash}.mp3`, {
				signal: AbortSignal.timeout(WIKI_FETCH_TIMEOUT_MS),
			});
			if (!response.ok) {
				if (response.status >= 500) cooldown.until = Date.now() + WIKI_FAILURE_COOLDOWN_MS;
				return null;
			}
			const data = Buffer.from(await response.arrayBuffer());
			if (data.length === 0) return null;
			const stored = storeAudioClip({ key, lang, voice: WIKI_VOICE, tier: "slovak-wiki", text, ext: "mp3", data });
			return { file: stored.absolute, bytes: stored.bytes, key };
		} catch (error) {
			cooldown.until = Date.now() + WIKI_FAILURE_COOLDOWN_MS;
			console.warn("[tts] wiki clip failed, falling through:", error instanceof Error ? error.message : error);
			return null;
		}
	})().finally(() => {
		inFlight.delete(key);
	});
	inFlight.set(key, download);
	return download;
}
