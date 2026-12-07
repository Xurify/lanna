/**
 * ElevenLabs audio for every story on the shelf, made ahead of time. The
 * reader asks /api/tts for each sentence with the voice `storySpeech`
 * picks; this makes the same clips in one go, so a story plays at once and
 * never falls back to Edge. The plan counts the characters first, so the
 * cost is known before anything is spent; one batch runs at a time and
 * reports its progress (GET /api/read/audio, `npm run audio:stories`).
 */

import { emit } from "../core/events.ts";
import { processWide } from "../core/process-wide.ts";
import { languageByCode } from "../core/language.ts";
import { storySpeech, type StoryAudioJob, type StoryAudioStatus } from "../core/reading.ts";
import { findAudioClip } from "../store/corpus.ts";
import { storyStore } from "../store/stories.ts";
import { regenCost, regenerate, type RegenItem, type RegenPlan } from "./audio-regen.ts";
import { activeLanguage } from "./active-language.ts";
import { keyValue } from "./keys.ts";
import { library } from "./reading.ts";
import { assignVoices, availableVoiceIds } from "./voices.ts";
import {
	elevenLabsModelsFor,
	elevenLabsVoiceFor,
	keptByElevenLabs,
	latestElevenLabsModel,
	ttsCacheKey,
	ttsVoice,
} from "./tts.ts";

/** A kept story whose cast speaks in voices the ElevenLabs account no
 *  longer lists (the retired premade set) gets voices it does list; a cast
 *  member whose voice still works keeps it, so their clips stay. Returns
 *  how many stories changed. Does nothing when the voice list cannot be read. */
export async function revoiceStories(): Promise<number> {
	const available = await availableVoiceIds();
	if (!available) return 0;
	let changed = 0;
	for (const entry of library()) {
		const story = storyStore.get(entry.id);
		if (!story?.cast?.some((c) => c.voice && !available.has(c.voice))) continue;
		const kept = new Set(story.cast.map((c) => c.voice).filter((v): v is string => !!v && available.has(v)));
		const free = new Set([...available].filter((id) => !kept.has(id)));
		const lost = story.cast.filter((c) => !c.voice || !available.has(c.voice));
		const fresh = new Map(assignVoices(lost, free).map((c) => [c.name, c.voice]));
		storyStore.replace({
			...story,
			cast: story.cast.map((c) => (fresh.has(c.name) ? { ...c, voice: fresh.get(c.name) } : c)),
		});
		changed++;
	}
	return changed;
}

export interface StoryAudioPlan extends RegenPlan {
	stories: number;
	/** Stories whose every sentence already has an ElevenLabs clip. */
	storiesReady: number;
}

export function storyAudioPlan(): StoryAudioPlan {
	const items: RegenItem[] = [];
	const planned = new Set<string>();
	const kept: Record<string, number> = {};
	const keep = (why: string) => (kept[why] = (kept[why] ?? 0) + 1);
	let stories = 0;
	let storiesReady = 0;
	for (const entry of library()) {
		const story = storyStore.get(entry.id);
		if (!story) continue;
		stories++;
		const lang = languageByCode(story.lang) ?? [activeLanguage()].find((l) => l.code === story.lang);
		if (!lang || elevenLabsModelsFor(lang.code).length === 0) {
			keep("no ElevenLabs model reads the language");
			continue;
		}
		let missing = 0;
		for (const sentence of story.sentences) {
			const text = sentence.sk.trim();
			if (!text) continue;
			const speech = storySpeech(story, sentence);
			const voice = ttsVoice(speech.voice);
			if (!elevenLabsVoiceFor(voice, lang.code)) {
				keep("no ElevenLabs voice for the speaker");
				continue;
			}
			const key = ttsCacheKey({ text, lang: lang.code, voice });
			const hit = findAudioClip(key);
			if (keptByElevenLabs(key, lang.code)) continue;
			missing++;
			if (planned.has(key)) continue;
			planned.add(key);
			items.push({
				entry: {
					key,
					lang: lang.code,
					voice,
					text,
					file: hit?.file ?? "",
				},
				lang,
				reason: hit ? "made without ElevenLabs" : "not made yet",
				chars: [...text].length,
				style: speech.style,
			});
		}
		if (missing === 0) storiesReady++;
	}
	return {
		model: latestElevenLabsModel(),
		items,
		chars: items.reduce((n, i) => n + i.chars, 0),
		kept,
		stories,
		storiesReady,
	};
}

const job = processWide("storyAudio.job", () => ({ current: null as StoryAudioJob | null }));
const statusCache = processWide("storyAudio.statusCache", () => ({
	key: "",
	at: 0,
	value: null as StoryAudioStatus | null,
}));
const STATUS_CACHE_TTL_MS = 2_000;

export function storyAudioJob(): StoryAudioJob | null {
	return job.current;
}

function invalidateStatusCache(): void {
	statusCache.value = null;
}

export function storyAudioStatus(): StoryAudioStatus {
	const plan = storyAudioPlan();
	return {
		hasKey: !!keyValue("ELEVENLABS_API_KEY"),
		stories: plan.stories,
		storiesReady: plan.storiesReady,
		sentences: plan.items.length,
		chars: plan.chars,
		cost: regenCost(plan.chars),
		job: job.current,
	};
}

export async function storyAudioStatusAsync(): Promise<StoryAudioStatus> {
	const hasKey = !!keyValue("ELEVENLABS_API_KEY");
	const storyGeneration = storyStore.listSnapshot().generation;
	const activeJob = job.current;
	const cacheKey = `${activeLanguage().code}|${storyGeneration}|${hasKey ? "1" : "0"}|${activeJob?.startedAt ?? ""}|${activeJob?.done ?? 0}|${activeJob?.failed ?? 0}|${activeJob?.finishedAt ?? ""}`;
	const nowMs = Date.now();
	if (statusCache.value && statusCache.key === cacheKey && nowMs - statusCache.at < STATUS_CACHE_TTL_MS) {
		return statusCache.value;
	}
	const entries = library();
	const items: RegenItem[] = [];
	const planned = new Set<string>();
	let stories = 0;
	let storiesReady = 0;
	for (let index = 0; index < entries.length; index += 1) {
		if (index > 0 && index % 4 === 0) {
			await new Promise<void>((resolve) => setImmediate(resolve));
		}
		const entry = entries[index]!;
		const story = storyStore.get(entry.id);
		if (!story) continue;
		stories++;
		const lang = languageByCode(story.lang) ?? [activeLanguage()].find((candidate) => candidate.code === story.lang);
		if (!lang || elevenLabsModelsFor(lang.code).length === 0) continue;
		let missing = 0;
		for (const sentence of story.sentences) {
			const text = sentence.sk.trim();
			if (!text) continue;
			const speech = storySpeech(story, sentence);
			const voice = ttsVoice(speech.voice);
			if (!elevenLabsVoiceFor(voice, lang.code)) continue;
			const key = ttsCacheKey({ text, lang: lang.code, voice });
			const hit = findAudioClip(key);
			if (keptByElevenLabs(key, lang.code)) continue;
			missing++;
			if (planned.has(key)) continue;
			planned.add(key);
			items.push({
				entry: {
					key,
					lang: lang.code,
					voice,
					text,
					file: hit?.file ?? "",
				},
				lang,
				reason: hit ? "made without ElevenLabs" : "not made yet",
				chars: [...text].length,
				style: speech.style,
			});
		}
		if (missing === 0) storiesReady++;
	}
	const chars = items.reduce((total, item) => total + item.chars, 0);
	const status: StoryAudioStatus = {
		hasKey,
		stories,
		storiesReady,
		sentences: items.length,
		chars,
		cost: regenCost(chars),
		job: job.current,
	};
	statusCache.key = cacheKey;
	statusCache.at = Date.now();
	statusCache.value = status;
	return status;
}

export class StoryAudioError extends Error {}

/** Start making every missing clip in the background; the returned promise
 *  settles when the batch is done (the script waits on it, the route does not). */
export function startStoryAudio(
	opts: { maxChars?: number; concurrency?: number; onClip?: (item: RegenItem, ok: boolean) => void } = {},
): Promise<StoryAudioJob> {
	if (job.current && !job.current.finishedAt) throw new StoryAudioError("Audio is already being made.");
	if (!keyValue("ELEVENLABS_API_KEY")) throw new StoryAudioError("Add an ElevenLabs key in Settings first.");
	const plan = storyAudioPlan();
	const running: StoryAudioJob = {
		total: plan.items.length,
		done: 0,
		failed: 0,
		chars: 0,
		startedAt: new Date().toISOString(),
	};
	job.current = running;
	invalidateStatusCache();
	emit("story-audio-changed", {});
	let lastEmitAt = Date.now();
	return regenerate(plan, {
		maxChars: opts.maxChars,
		concurrency: opts.concurrency ?? 3,
		onClip: (item, ok) => {
			if (ok) {
				running.done++;
				running.chars += item.chars;
			} else running.failed++;
			invalidateStatusCache();
			const nowMs = Date.now();
			if (nowMs - lastEmitAt >= 400) {
				lastEmitAt = nowMs;
				emit("story-audio-changed", {});
			}
			opts.onClip?.(item, ok);
		},
	})
		.then((result) => {
			if (result.failed[0]) running.error = result.failed[0].error;
			return running;
		})
		.catch((error: unknown) => {
			running.error = error instanceof Error ? error.message : String(error);
			return running;
		})
		.finally(() => {
			running.finishedAt = new Date().toISOString();
			invalidateStatusCache();
			emit("story-audio-changed", {});
		});
}
