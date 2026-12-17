"use client";

import { useState, useSyncExternalStore } from "react";
import { LoaderCircleIcon, Volume2Icon, VolumeOffIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { CapLabel } from "@/components/ui/cap-label";
import { IconSwap } from "@/components/ui/icon-swap";
import { sharedJson } from "@/lib/shared-fetch";
import { markAudioInline, SILENT_WAV_DATA_URI } from "@/components/audio-unlock";
import { soundOn, subscribeSound, unlockSound, volume } from "@/components/lesson/sound";
import { registerSpeechStopper, stopSpeaking } from "@/components/speech-control";
import { LANGUAGES, VOICE_TTS_ENGINE_STORAGE_KEY, isLanguageId, voiceLanguage, type LanguageInfo } from "@/src/core";

export { stopSpeaking };
export { stopPageSpeech } from "@/components/speech-control";

let profilePromise: Promise<LanguageInfo> | null = null;
let knownLanguage: LanguageInfo | null = null;
const languageListeners = new Set<() => void>();

function builtinFromDocument(): LanguageInfo | null {
	if (typeof document === "undefined") return null;
	const id = document.documentElement.dataset.lannaLanguage;
	return isLanguageId(id) ? (LANGUAGES[id] ?? null) : null;
}

function resolveLanguageSync(): LanguageInfo | null {
	if (knownLanguage) return knownLanguage;
	const domLanguage = builtinFromDocument();
	if (domLanguage) {
		knownLanguage = domLanguage;
		return domLanguage;
	}
	return null;
}

function activeLanguage(): Promise<LanguageInfo> {
	const immediate = resolveLanguageSync();
	if (immediate) return Promise.resolve(immediate);
	profilePromise ??= sharedJson<{ active?: string; language?: LanguageInfo }>("/api/profile")
		.then(
			(profile) =>
				profile.language ?? (isLanguageId(profile.active) ? LANGUAGES[profile.active] : undefined) ?? LANGUAGES.slovak,
		)
		.catch(() => LANGUAGES.slovak)
		.then((language) => {
			knownLanguage = language;
			languageListeners.forEach((notify) => notify());
			return language;
		});
	return profilePromise;
}

function subscribeLanguage(onChange: () => void): () => void {
	languageListeners.add(onChange);
	const domLanguage = !knownLanguage ? builtinFromDocument() : null;
	if (domLanguage) {
		knownLanguage = domLanguage;
		queueMicrotask(onChange);
	} else if (!knownLanguage) {
		void activeLanguage();
	}
	return () => {
		languageListeners.delete(onChange);
	};
}

// A client value that differs from the server snapshot makes React discard the tree during hydration.
export function useActiveLanguage(): LanguageInfo | null {
	return useSyncExternalStore(
		subscribeLanguage,
		() => knownLanguage,
		() => null,
	);
}

export const SPEEDS = [0.75, 1, 1.25] as const;
const SPEED_KEY = "lanna-tts-speed";
const speedListeners = new Set<() => void>();

function readSpeed(): number {
	try {
		const stored = Number(localStorage.getItem(SPEED_KEY));
		return (SPEEDS as readonly number[]).includes(stored) ? stored : 1;
	} catch {
		return 1;
	}
}

export function setSpeed(speedValue: number): void {
	try {
		localStorage.setItem(SPEED_KEY, String(speedValue));
	} catch {
		// Browsers with storage blocked keep the choice for this page only.
	}
	memorySpeed = speedValue;
	for (const listener of speedListeners) listener();
}

let memorySpeed: number | null = null;
function currentSpeed(): number {
	return memorySpeed ?? (memorySpeed = readSpeed());
}

export function useSpeed(): number {
	return useSyncExternalStore(
		(callback) => {
			speedListeners.add(callback);
			return () => speedListeners.delete(callback);
		},
		currentSpeed,
		() => 1,
	);
}

export function SpeedToggle({ className }: { className?: string }) {
	const speed = useSpeed();
	const next = SPEEDS[(SPEEDS.indexOf(speed as (typeof SPEEDS)[number]) + 1) % SPEEDS.length] ?? 1;
	return (
		<button
			type="button"
			onMouseDown={(event) => event.preventDefault()}
			onClick={() => setSpeed(next)}
			aria-label={`Playback speed ${speed}×, click for ${next}×`}
			title="Playback speed"
			className={cn(
				"rounded-sm px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground transition-colors hover:bg-accent hover:text-foreground",
				className,
			)}
		>
			{speed}×
		</button>
	);
}

let playing: { audio: HTMLAudioElement; gain: number; url: string } | null = null;
let unlockedAudio: HTMLAudioElement | null = null;
let audioUnlocked = false;
subscribeSound(() => {
	if (playing) playing.audio.volume = Math.min(1, volume() * playing.gain);
	if (!soundOn()) clearSpeechNotice();
});

// WebKit unlocks HTMLAudioElement per instance inside a user gesture (touchstart/click/keydown);
// reusing that single element lets async TTS fetches and next-card autoplay play on iOS Safari.
export function unlockSpeechAudio(): void {
	unlockSound();
	if (audioUnlocked || typeof Audio === "undefined") return;
	if (!unlockedAudio) unlockedAudio = new Audio();
	const element = unlockedAudio;
	markAudioInline(element);
	if (playing?.audio === element) {
		audioUnlocked = true;
		return;
	}
	element.src = SILENT_WAV_DATA_URI;
	const attempt = element.play();
	if (attempt && typeof attempt.then === "function") {
		void attempt
			.then(() => {
				audioUnlocked = true;
				if (element.src === SILENT_WAV_DATA_URI) element.pause();
			})
			.catch(() => {});
	} else {
		audioUnlocked = true;
	}
}

export function resetSpeechAudioForTests(): void {
	stopSpeaking();
	clearSpeechCache();
	unlockedAudio = null;
	audioUnlocked = false;
}
let stopCurrent: (() => void) | null = null;
let generation = 0;

type TtsTierName = "elevenlabs" | "edge" | "piper" | "wiki" | "browser";

const TTS_TIER_LABELS: Record<TtsTierName, string> = {
	elevenlabs: "ElevenLabs",
	edge: "Edge neural",
	piper: "Piper",
	wiki: "slovak.wiki",
	browser: "Browser voice",
};

export function ttsTierLabel(tier: TtsTierName): string {
	return TTS_TIER_LABELS[tier];
}

let ttsTier: TtsTierName | null = null;
const ttsTierListeners = new Set<() => void>();
function setTtsTier(tier: TtsTierName | null): void {
	if (ttsTier === tier) return;
	ttsTier = tier;
	for (const listener of ttsTierListeners) listener();
}

export function useTtsTier(): TtsTierName | null {
	return useSyncExternalStore(
		(listener) => {
			ttsTierListeners.add(listener);
			return () => ttsTierListeners.delete(listener);
		},
		() => ttsTier,
		() => null,
	);
}

let voicing: string | null = null;
const voicingListeners = new Set<() => void>();
function setVoicing(text: string | null): void {
	if (voicing === text) return;
	voicing = text;
	for (const listener of voicingListeners) listener();
}

export function useVoicing(): string | null {
	return useSyncExternalStore(
		(listener) => {
			voicingListeners.add(listener);
			return () => voicingListeners.delete(listener);
		},
		() => voicing,
		() => null,
	);
}

let speechNotice: string | null = null;
const speechNoticeListeners = new Set<() => void>();
function setSpeechNotice(message: string | null): void {
	if (speechNotice === message) return;
	speechNotice = message;
	for (const listener of speechNoticeListeners) listener();
}

export function clearSpeechNotice(): void {
	setSpeechNotice(null);
}

function useSpeechNotice(): string | null {
	return useSyncExternalStore(
		(listener) => {
			speechNoticeListeners.add(listener);
			return () => speechNoticeListeners.delete(listener);
		},
		() => speechNotice,
		() => null,
	);
}

registerSpeechStopper(() => {
	generation++;
	const stop = stopCurrent;
	stopCurrent = null;
	stop?.();
	setVoicing(null);
});

interface SpeakOptions {
	voice?: string;
	gender?: "female" | "male";
	style?: "narration" | "dialogue";
	slow?: boolean;
	prefer?: "elevenlabs";
	skip?: readonly ("elevenlabs" | "edge" | "piper")[];
	quick?: boolean;
}

// Chromium's pitch-preserving WSOLA time-stretch smears speech below 0.6×.
export function slowRate(speed: number): number {
	return Math.max(0.6, Math.min(0.7, speed * 0.8));
}

// Measured on data/audio: voice tiers differ by up to 7 dB (-15 to -22 dBFS of speech); louder clips attenuate to -20 dBFS.
const TARGET_DB = -20;
const GAIN_WAIT_MS = 1500;
const FETCH_TIMEOUT_MS = 15_000;
const CLIP_CACHE_LIMIT = 24;
const WARM_PRELOAD_LIMIT = 4;
const PREFETCH_FAIL_COOLDOWN_MS = 15_000;
const FAILED_URL_LIMIT = 32;
const BROWSER_VOICE_START_TIMEOUT_MS = 1500;
const BROWSER_NO_VOICE_TIMEOUT_MS = 350;

interface CachedClip {
	url: string;
	blob: Blob;
	tier: TtsTierName | null;
	gain: number;
	gainMeasured: boolean;
	gainPromise: Promise<number> | null;
}

interface WarmPreload {
	url: string;
	objectUrl: string;
	audio: HTMLAudioElement;
}

const clipCache = new Map<string, CachedClip>();
const warmPreloads = new Map<string, WarmPreload>();
const inFlightFetches = new Map<string, Promise<CachedClip | null>>();
const recentPrefetchFailures = new Map<string, number>();

function releaseAudioElement(audio: HTMLAudioElement, objectUrl: string): void {
	audio.onended = null;
	audio.onerror = null;
	audio.pause();
	// Chromium logs ERR_FILE_NOT_FOUND for a blob URL revoked while the element is still fetching it; dropping the source first aborts that fetch.
	audio.removeAttribute("src");
	audio.load();
	URL.revokeObjectURL(objectUrl);
}

function touchClip(url: string): CachedClip | null {
	const entry = clipCache.get(url);
	if (!entry) return null;
	clipCache.delete(url);
	clipCache.set(url, entry);
	return entry;
}

function storeClip(entry: CachedClip): void {
	clipCache.delete(entry.url);
	clipCache.set(entry.url, entry);
	while (clipCache.size > CLIP_CACHE_LIMIT) {
		const oldestKey = clipCache.keys().next().value;
		if (oldestKey === undefined) break;
		clipCache.delete(oldestKey);
		const evictedWarm = warmPreloads.get(oldestKey);
		if (evictedWarm) {
			warmPreloads.delete(oldestKey);
			releaseAudioElement(evictedWarm.audio, evictedWarm.objectUrl);
		}
	}
}

function addWarmPreload(entry: CachedClip): void {
	if (typeof Audio === "undefined" || typeof URL?.createObjectURL !== "function") return;
	const existing = warmPreloads.get(entry.url);
	if (existing) {
		warmPreloads.delete(entry.url);
		warmPreloads.set(entry.url, existing);
		return;
	}
	const objectUrl = URL.createObjectURL(entry.blob);
	const audio = new Audio(objectUrl);
	audio.preload = "auto";
	if (typeof window !== "undefined") audio.load();
	warmPreloads.set(entry.url, { url: entry.url, objectUrl, audio });
	while (warmPreloads.size > WARM_PRELOAD_LIMIT) {
		const oldestKey = warmPreloads.keys().next().value;
		if (oldestKey === undefined) break;
		const evicted = warmPreloads.get(oldestKey);
		warmPreloads.delete(oldestKey);
		if (evicted) releaseAudioElement(evicted.audio, evicted.objectUrl);
	}
}

function takeWarmPreload(url: string): WarmPreload | null {
	const warm = warmPreloads.get(url);
	if (!warm) return null;
	warmPreloads.delete(url);
	return warm;
}

function rememberPrefetchFailure(url: string): void {
	recentPrefetchFailures.delete(url);
	recentPrefetchFailures.set(url, Date.now() + PREFETCH_FAIL_COOLDOWN_MS);
	while (recentPrefetchFailures.size > FAILED_URL_LIMIT) {
		const oldestKey = recentPrefetchFailures.keys().next().value;
		if (oldestKey === undefined) break;
		recentPrefetchFailures.delete(oldestKey);
	}
}

export function clearSpeechCache(): void {
	for (const warm of warmPreloads.values()) {
		releaseAudioElement(warm.audio, warm.objectUrl);
	}
	warmPreloads.clear();
	clipCache.clear();
	inFlightFetches.clear();
	recentPrefetchFailures.clear();
}

export function speechCacheStats(): { clips: number; warmPreloads: number; inFlight: number } {
	return {
		clips: clipCache.size,
		warmPreloads: warmPreloads.size,
		inFlight: inFlightFetches.size,
	};
}

if (typeof window !== "undefined") {
	window.addEventListener("pagehide", clearSpeechCache);
	window.addEventListener("online", () => {
		recentPrefetchFailures.clear();
		clearSpeechNotice();
	});
}

async function measureGain(blob: Blob): Promise<number> {
	if (typeof OfflineAudioContext === "undefined") return 1;
	try {
		const buffer = await new OfflineAudioContext(1, 1, 22050).decodeAudioData(await blob.arrayBuffer());
		const data = buffer.getChannelData(0);
		const size = Math.round(buffer.sampleRate * 0.05);
		const powers: number[] = [];
		let peak = 0;
		for (let offset = 0; offset + size <= data.length; offset += size) {
			let sum = 0;
			for (let sampleIndex = offset; sampleIndex < offset + size; sampleIndex++) {
				sum += data[sampleIndex]! * data[sampleIndex]!;
			}
			const power = sum / size;
			powers.push(power);
			if (power > peak) peak = power;
		}
		if (peak <= 0) return 1;
		const floor = peak / 1000;
		const speech = powers.filter((power) => power >= floor);
		if (speech.length === 0) return 1;
		const decibels = 10 * Math.log10(speech.reduce((total, power) => total + power, 0) / speech.length);
		return Math.min(1, 10 ** ((TARGET_DB - decibels) / 20));
	} catch {
		return 1;
	}
}

function ensureGain(entry: CachedClip): Promise<number> {
	if (entry.gainMeasured) return Promise.resolve(entry.gain);
	if (!entry.gainPromise) {
		entry.gainPromise = Promise.race([
			measureGain(entry.blob),
			new Promise<number>((resolve) => setTimeout(() => resolve(1), GAIN_WAIT_MS)),
		]).then((measured) => {
			entry.gain = measured;
			entry.gainMeasured = true;
			if (playing && playing.url === entry.url) {
				playing.gain = measured;
				playing.audio.volume = Math.min(1, volume() * measured);
			}
			return measured;
		});
	}
	return entry.gainPromise;
}

function preferredTtsEngine(): "auto" | "elevenlabs" | "edge" {
	try {
		const stored = localStorage.getItem(VOICE_TTS_ENGINE_STORAGE_KEY);
		return stored === "elevenlabs" || stored === "edge" ? stored : "auto";
	} catch {
		return "auto";
	}
}

function ttsUrl(code: string, text: string, options: SpeakOptions = {}): string {
	const query = new URLSearchParams({ lang: code, text });
	if (options.voice) query.set("voice", options.voice);
	if (options.gender) query.set("gender", options.gender);
	if (options.style) query.set("style", options.style);
	const engine = preferredTtsEngine();
	const prefer = options.prefer ?? (engine === "elevenlabs" ? "elevenlabs" : undefined);
	const skip = options.skip ?? (engine === "edge" ? (["elevenlabs"] as const) : undefined);
	if (prefer) query.set("prefer", prefer);
	if (skip && skip.length > 0) query.set("skip", skip.join(","));
	if (options.quick) query.set("quick", "1");
	return `/api/tts?${query.toString()}`;
}

function parseTierHeader(headerValue: string | null): TtsTierName | null {
	if (headerValue === "elevenlabs" || headerValue === "edge" || headerValue === "piper" || headerValue === "wiki") {
		return headerValue;
	}
	return null;
}

function fetchClip(url: string, options: { warmPreload: boolean; fromPrefetch: boolean }): Promise<CachedClip | null> {
	const cached = touchClip(url);
	if (cached) {
		if (options.warmPreload) addWarmPreload(cached);
		return Promise.resolve(cached);
	}
	if (options.fromPrefetch) {
		const retryAfter = recentPrefetchFailures.get(url);
		if (retryAfter && retryAfter > Date.now()) return Promise.resolve(null);
	}
	const pending = inFlightFetches.get(url);
	if (pending) {
		if (options.warmPreload) {
			void pending.then((entry) => {
				if (entry && soundOn()) addWarmPreload(entry);
			});
		}
		return pending;
	}

	const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
	const timeoutId = controller ? setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS) : null;
	const requestPromise = fetch(url, controller ? { signal: controller.signal } : undefined)
		.then(async (response): Promise<CachedClip | null> => {
			if (!response.ok || response.status === 204) {
				if (!options.fromPrefetch) {
					console.warn(
						`[Speech] no server voice (HTTP ${response.status}${response.headers.get("x-tts-fallback") ? ", every voice service failed" : ""})`,
					);
				}
				rememberPrefetchFailure(url);
				return null;
			}
			const blob = await response.blob();
			if (blob.size === 0) {
				rememberPrefetchFailure(url);
				return null;
			}
			recentPrefetchFailures.delete(url);
			const entry: CachedClip = {
				url,
				blob,
				tier: parseTierHeader(response.headers.get("x-tts-tier")),
				gain: 1,
				gainMeasured: false,
				gainPromise: null,
			};
			storeClip(entry);
			void ensureGain(entry);
			if (options.warmPreload && soundOn()) addWarmPreload(entry);
			return entry;
		})
		.catch(() => {
			if (!options.fromPrefetch) console.warn("[Speech] no server voice (no answer)");
			rememberPrefetchFailure(url);
			return null;
		})
		.finally(() => {
			if (timeoutId !== null) clearTimeout(timeoutId);
			inFlightFetches.delete(url);
		});

	inFlightFetches.set(url, requestPromise);
	return requestPromise;
}

function speakWithBrowser(text: string, language: LanguageInfo, rate: number): Promise<void> {
	return new Promise((resolve) => {
		if (typeof window === "undefined" || !("speechSynthesis" in window)) {
			setSpeechNotice("Voice audio is unavailable offline.");
			return resolve();
		}
		window.speechSynthesis.cancel();
		const utterance = new SpeechSynthesisUtterance(text);
		utterance.lang = language.tag;
		utterance.rate = rate;
		utterance.volume = volume();
		const voice = window.speechSynthesis
			.getVoices()
			.find((candidate) => candidate.lang.toLowerCase().startsWith(language.code));
		if (voice) {
			utterance.voice = voice;
		} else {
			setSpeechNotice(`Voice audio is unavailable for ${language.english} right now.`);
			console.warn(
				`[Speech] this ${navigator.userAgent.includes("Electron") ? "desktop app" : "browser"} has no system voice for ${language.tag}; nothing may play`,
			);
		}
		let settled = false;
		let started = false;
		let startWatchdog: ReturnType<typeof setTimeout> | null = null;
		const finish = () => {
			if (settled) return;
			settled = true;
			if (startWatchdog !== null) clearTimeout(startWatchdog);
			if (stopCurrent === stop) stopCurrent = null;
			setVoicing(null);
			resolve();
		};
		const stop = () => {
			window.speechSynthesis.cancel();
			finish();
		};
		stopCurrent = stop;
		utterance.onstart = () => {
			started = true;
			if (startWatchdog !== null) clearTimeout(startWatchdog);
		};
		utterance.onend = finish;
		utterance.onerror = () => {
			setSpeechNotice("Voice audio is unavailable right now.");
			finish();
		};
		// Chromium and Electron can leave speechSynthesis.speak() pending without firing onend or onerror when no voice or audio sink is available.
		startWatchdog = setTimeout(
			() => {
				if (!started && !settled) {
					setSpeechNotice("Voice audio is unavailable right now.");
					window.speechSynthesis.cancel();
					finish();
				}
			},
			voice ? BROWSER_VOICE_START_TIMEOUT_MS : BROWSER_NO_VOICE_TIMEOUT_MS,
		);
		setVoicing(text);
		window.speechSynthesis.speak(utterance);
	});
}

function playClipEntry(entry: CachedClip, text: string, rate: number): Promise<void> {
	clearSpeechNotice();
	if (entry.tier) setTtsTier(entry.tier);
	const preloaded = takeWarmPreload(entry.url);
	const objectUrl = preloaded ? preloaded.objectUrl : URL.createObjectURL(entry.blob);
	let audio = preloaded ? preloaded.audio : new Audio(objectUrl);
	const prepare = (element: HTMLAudioElement) => {
		markAudioInline(element);
		element.preload = "auto";
		element.volume = Math.min(1, volume() * entry.gain);
		element.playbackRate = rate;
	};
	prepare(audio);
	if (!entry.gainMeasured) void ensureGain(entry);

	return new Promise<void>((resolve) => {
		let settled = false;
		let stopped = false;
		const finish = () => {
			if (settled) return;
			settled = true;
			if (stopCurrent === stop) stopCurrent = null;
			if (playing?.audio === audio) playing = null;
			setVoicing(null);
			releaseAudioElement(audio, objectUrl);
			resolve();
		};
		const stop = () => {
			stopped = true;
			finish();
		};
		const attach = (element: HTMLAudioElement) => {
			playing = { audio: element, gain: entry.gain, url: entry.url };
			element.onended = finish;
			element.onerror = (error) => {
				if (!stopped) console.warn("[Speech] audio element error:", error);
				finish();
			};
		};
		const fail = (error: unknown) => {
			if (!stopped) console.warn("[Speech] audio play rejected:", error);
			finish();
		};
		stopCurrent = stop;
		setVoicing(text);
		attach(audio);
		audio.play().catch((error: unknown) => {
			if (settled) return;
			const fallback = unlockedAudio;
			const blocked = error instanceof DOMException && error.name === "NotAllowedError";
			if (!blocked || !fallback || fallback === audio) return fail(error);
			// WebKit refuses an element created outside a gesture; replay on the one unlocked from a tap.
			audio.onended = null;
			audio.onerror = null;
			audio.pause();
			audio.removeAttribute("src");
			audio.load();
			audio = fallback;
			audio.onended = null;
			audio.onerror = null;
			prepare(audio);
			audio.src = objectUrl;
			attach(audio);
			audio.play().catch(fail);
		});
	});
}

export function speak(text: string, lang?: LanguageInfo, options: SpeakOptions = {}): Promise<void> {
	stopSpeaking();
	if (!soundOn()) return Promise.resolve();
	if (typeof document !== "undefined" && !audioUnlocked && !unlockedAudio) {
		unlockSpeechAudio();
	}
	const mine = generation;
	const rate = options.slow ? slowRate(currentSpeed()) : currentSpeed();
	const immediateLanguage = lang ?? resolveLanguageSync();
	if (immediateLanguage) {
		const url = ttsUrl(immediateLanguage.code, text, options);
		const cached = touchClip(url);
		if (cached) {
			return playClipEntry(cached, text, rate);
		}
	}
	return speakAsync(text, immediateLanguage, options, mine, rate);
}

async function speakAsync(
	text: string,
	resolvedLanguage: LanguageInfo | null,
	options: SpeakOptions,
	mine: number,
	rate: number,
): Promise<void> {
	const language = resolvedLanguage ?? (await activeLanguage());
	if (mine !== generation || !soundOn()) return;
	const url = ttsUrl(language.code, text, options);
	const entry = await fetchClip(url, { warmPreload: false, fromPrefetch: false });
	if (mine !== generation || !soundOn()) return;
	if (!entry) {
		setTtsTier("browser");
		return speakWithBrowser(text, language, rate);
	}
	return playClipEntry(entry, text, rate);
}

export function prefetchSpeech(text: string, code: string, options: SpeakOptions = {}): void {
	if (!soundOn()) return;
	const trimmed = text.trim();
	if (!trimmed) return;
	const url = ttsUrl(code, trimmed, options);
	void fetchClip(url, { warmPreload: true, fromPrefetch: true });
}

export function prefetchSpeechQueue(
	items: ReadonlyArray<{ text: string; options?: SpeakOptions } | string | null | undefined>,
	code: string,
): void {
	if (!soundOn()) return;
	let queued = 0;
	for (const item of items) {
		if (queued >= WARM_PRELOAD_LIMIT) break;
		const text = typeof item === "string" ? item : item?.text;
		if (!text?.trim()) continue;
		const options = typeof item === "string" ? undefined : item?.options;
		prefetchSpeech(text, code, options);
		queued += 1;
	}
}

export function SpeechNotice({ className }: { className?: string }) {
	const notice = useSpeechNotice();
	if (!notice) return null;
	return (
		<p
			role="status"
			aria-live="polite"
			data-testid="speech-unavailable"
			className={cn("inline-flex items-center gap-1.5 font-ui text-[13px] text-ink-3", className)}
		>
			<VolumeOffIcon className="size-3.5 shrink-0" strokeWidth={1.6} aria-hidden="true" />
			<CapLabel>{notice}</CapLabel>
		</p>
	);
}

export function PlayButton({
	text,
	className,
	label,
	lang,
}: {
	text: string;
	className?: string;
	label?: string;
	lang?: LanguageInfo;
}) {
	const [loading, setLoading] = useState(false);
	const active = useVoicing() === text;
	const play = () => {
		if (active) {
			stopSpeaking();
			setLoading(false);
			return;
		}
		if (loading) return;
		setLoading(true);
		void speak(text, lang).finally(() => setLoading(false));
	};
	// A span with button role: a nested <button> is invalid inside a quiz option and breaks hydration.
	return (
		<span
			role="button"
			tabIndex={0}
			aria-pressed={active}
			onMouseDown={(event) => event.preventDefault()}
			onClick={(event) => {
				event.stopPropagation();
				play();
			}}
			onKeyDown={(event) => {
				if (event.key === "Enter" || event.key === " ") {
					event.preventDefault();
					event.stopPropagation();
					play();
				}
			}}
			aria-label={label ?? (active ? `Stop “${text}”` : `Play “${text}”`)}
			title={active ? "Stop" : "Play"}
			className={cn(
				"inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-md align-middle transition-colors hover:bg-accent hover:text-foreground",
				active ? "text-teal-2" : "text-muted-foreground",
				className,
			)}
		>
			<IconSwap
				activeKey={loading && !active ? "loading" : "speaker"}
				icons={[
					{ key: "loading", icon: <LoaderCircleIcon className="size-3.5 animate-spin" strokeWidth={1.6} /> },
					{ key: "speaker", icon: <Volume2Icon className="size-3.5" strokeWidth={1.6} /> },
				]}
			/>
		</span>
	);
}

export function SpokenPhrase({ text, lang: other }: { text: string; lang?: LanguageInfo }) {
	const active = useActiveLanguage();
	const lang = other ?? active;
	return (
		<span
			className="lanna-spoken inline-flex items-baseline gap-0.5 rounded-md bg-primary/5 pl-1.5 pr-0.5 font-medium text-foreground"
			data-testid="spoken-phrase"
			lang={lang?.code}
		>
			<span>{text}</span>
			<PlayButton text={text} lang={other} className="size-5 self-center" />
		</span>
	);
}

export function spokenText(code: string): string | null {
	const match = /^\s*say:\s*([\s\S]+?)\s*$/i.exec(code);
	return match?.[1] ?? null;
}

export function spokenInOther(code: string): { text: string; lang: LanguageInfo } | null {
	const match = /^\s*say-([a-z]{2,3}):\s*([\s\S]+?)\s*$/i.exec(code);
	const lang = match ? voiceLanguage(match[1]!.toLowerCase()) : undefined;
	return match && lang ? { text: match[2]!, lang } : null;
}
