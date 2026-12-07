import * as fs from "node:fs";
import * as path from "node:path";
import { PATHS } from "../../config.ts";
import { foldDiacritics } from "../core/language.ts";
import { processWide } from "../core/process-wide.ts";
import { audioKey, findAudioClip, storeAudioClip } from "../store/corpus.ts";

const WIKI_VOICE = "slovak-wiki";

interface WikiClipRef {
	kind: string;
	hash: string;
}

interface WikiAudio {
	base: string;
	clips: Record<string, WikiClipRef>;
	folded: Map<string, WikiClipRef | null> | null;
}

const loaded = processWide("wikiAudio", () => new Map<string, WikiAudio | null>());

function load(profile: string): WikiAudio | null {
	if (loaded.has(profile)) return loaded.get(profile)!;
	let wiki: WikiAudio | null = null;
	try {
		const raw = JSON.parse(fs.readFileSync(path.join(PATHS.curriculum, profile, "wiki-audio.json"), "utf-8")) as {
			base: string;
			clips: Record<string, WikiClipRef>;
		};
		wiki = { base: raw.base, clips: raw.clips, folded: null };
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

export async function wikiClip(profile: string, lang: string, text: string): Promise<{ file: string } | null> {
	const wiki = load(profile);
	if (!wiki) return null;
	const key = wikiAudioKey(lang, text);
	const hit = findAudioClip(key);
	if (hit) return { file: hit.absolute };
	const clip = find(wiki, text);
	if (!clip) return null;
	try {
		const response = await fetch(`${wiki.base}/${clip.kind}/${clip.hash}.mp3`, { signal: AbortSignal.timeout(15_000) });
		if (!response.ok) return null;
		const data = Buffer.from(await response.arrayBuffer());
		if (data.length === 0) return null;
		const stored = storeAudioClip({ key, lang, voice: WIKI_VOICE, tier: "slovak-wiki", text, ext: "mp3", data });
		return { file: stored.absolute };
	} catch (error) {
		console.warn("[tts] wiki clip failed, falling through:", error instanceof Error ? error.message : error);
		return null;
	}
}
