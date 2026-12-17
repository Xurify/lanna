import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { loadLexicon } from "../agent/lexicon.ts";
import { processWide } from "../core/process-wide.ts";
import { LANGUAGES, voiceLanguage, type LanguageInfo } from "../core/language.ts";
import { activeLanguage } from "./active-language.ts";
import { entryLemma, exampleText } from "../core/review.ts";
import { chatStore } from "../store/chats.ts";
import {
	audioKey,
	findAudioClip,
	migrateLegacyAudio,
	setAsideAudioClip,
	storeAudioClip,
	type MigrationCandidate,
} from "../store/corpus.ts";
import { reviewStore } from "../store/review.ts";
import { keyValue, redactSecrets } from "./keys.ts";
import { sharedClip } from "./shared-audio.ts";
import { recordVoiceUsage } from "./voice-usage.ts";
import { resetWikiAudioCooldown, wikiClip } from "./wiki-audio.ts";

export type TtsTier = "elevenlabs" | "edge" | "piper";

interface TtsRequest {
	text: string;
	lang: string;
	voice?: string;
	gender?: "female" | "male";
	style?: "narration" | "dialogue";
	skip?: TtsTier[];
	prefer?: "elevenlabs";
	quick?: boolean;
}

const VOICE_ID = /^[A-Za-z0-9_-]{8,64}$/;
const EDGE_VOICE_NAME = /^[a-z]{2,3}-[A-Z]{2}-[A-Za-z]+Neural$/;

export interface TtsVoiceOption {
	id: string;
	name: string;
	detail?: string;
}

export interface TtsVoiceCatalog {
	elevenLabsReady: boolean;
	edge: TtsVoiceOption[];
	elevenlabs: TtsVoiceOption[];
}

// Microsoft Edge Neural English voices supported by msedge-tts.
export const EDGE_ENGLISH_VOICES: readonly TtsVoiceOption[] = [
	{ id: "en-US-AvaNeural", name: "Ava", detail: "US · Warm" },
	{ id: "en-US-AndrewNeural", name: "Andrew", detail: "US · Calm" },
	{ id: "en-US-EmmaNeural", name: "Emma", detail: "US · Clear" },
	{ id: "en-US-BrianNeural", name: "Brian", detail: "US · Casual" },
	{ id: "en-GB-SoniaNeural", name: "Sonia", detail: "UK · Bright" },
	{ id: "en-GB-RyanNeural", name: "Ryan", detail: "UK · Steady" },
];

// ElevenLabs premade voice IDs used as fallback when /v1/voices is unreachable.
const FALLBACK_ELEVENLABS_VOICES: readonly TtsVoiceOption[] = [
	{ id: "Xb7hH8MSUJpSbSDYk0k2", name: "Alice", detail: "British · Clear" },
	{ id: "JBFqnCBsd6RMkjVDRZzb", name: "George", detail: "British · Warm" },
	{ id: "21m00Tcm4TlvDq8ikWAM", name: "Rachel", detail: "American · Calm" },
	{ id: "9BWtsMINqrJLrRacOk9x", name: "Aria", detail: "American · Expressive" },
	{ id: "CwhRBWXzGAHq8TQ4Fs17", name: "Roger", detail: "American · Laid-back" },
	{ id: "pNInz6obpgDQGcFmaJgB", name: "Adam", detail: "American · Deep" },
];

const ELEVENLABS_VOICES_TTL_MS = 5 * 60_000;
const ELEVENLABS_VOICES_TIMEOUT_MS = 6_000;
const elevenLabsVoicesCache = processWide("tts.elevenLabsVoices", () => ({
	keyTag: "",
	at: 0,
	voices: null as TtsVoiceOption[] | null,
}));

export function isEdgeVoiceName(value: string | null | undefined): value is string {
	return typeof value === "string" && EDGE_VOICE_NAME.test(value);
}

export function ttsVoice(value: string | null | undefined): string {
	if (value === "male" || value === "female") return value;
	if (isEdgeVoiceName(value)) return value;
	return value && VOICE_ID.test(value) ? value : "female";
}

export async function listTtsVoices(): Promise<TtsVoiceCatalog> {
	const key = keyValue("ELEVENLABS_API_KEY");
	const edge = [...EDGE_ENGLISH_VOICES];
	if (!key) {
		return { elevenLabsReady: false, edge, elevenlabs: [...FALLBACK_ELEVENLABS_VOICES] };
	}
	const keyTag = `${key.slice(0, 6)}:${key.length}`;
	const now = Date.now();
	if (
		elevenLabsVoicesCache.voices &&
		elevenLabsVoicesCache.keyTag === keyTag &&
		now - elevenLabsVoicesCache.at < ELEVENLABS_VOICES_TTL_MS
	) {
		return { elevenLabsReady: true, edge, elevenlabs: elevenLabsVoicesCache.voices };
	}
	try {
		const response = await fetch("https://api.elevenlabs.io/v1/voices", {
			headers: { "xi-api-key": key, accept: "application/json" },
			signal: AbortSignal.timeout(ELEVENLABS_VOICES_TIMEOUT_MS),
		});
		if (response.ok) {
			const body = (await response.json()) as {
				voices?: Array<{
					voice_id?: unknown;
					name?: unknown;
					category?: unknown;
					labels?: Record<string, unknown>;
				}>;
			};
			const fetched: TtsVoiceOption[] = [];
			for (const entry of body.voices ?? []) {
				if (typeof entry.voice_id !== "string" || !VOICE_ID.test(entry.voice_id)) continue;
				if (typeof entry.name !== "string" || !entry.name.trim()) continue;
				const accent = typeof entry.labels?.accent === "string" ? entry.labels.accent : "";
				const category = typeof entry.category === "string" && entry.category !== "premade" ? entry.category : "";
				const detail = [accent, category].filter(Boolean).join(" · ") || undefined;
				fetched.push({ id: entry.voice_id, name: entry.name.trim(), ...(detail ? { detail } : {}) });
			}
			if (fetched.length > 0) {
				elevenLabsVoicesCache.keyTag = keyTag;
				elevenLabsVoicesCache.at = now;
				elevenLabsVoicesCache.voices = fetched;
				return { elevenLabsReady: true, edge, elevenlabs: fetched };
			}
		}
	} catch {}
	return { elevenLabsReady: true, edge, elevenlabs: [...FALLBACK_ELEVENLABS_VOICES] };
}

interface TtsClip {
	file: string;
	contentType: string;
	tier: TtsTier | "cache" | "wiki";
	bytes?: number;
	etag?: string;
}

export const TTS_MAX_CHARS = 600;

// "Slovak Wiki Dictionary Neutral" narrator voice ID and ElevenLabs premade "Alice" voice ID for English tutor speech.
const DEFAULT_ELEVENLABS_VOICE: Record<string, string> = {
	sk: "YJsJ2Mt3VRr0gCiTY6DA",
	en: "Xb7hH8MSUJpSbSDYk0k2",
};

// ElevenLabs model language support (elevenlabs.io/docs/overview/models, read 2026-11-07):
// multilingual v2 = 29 languages (no Estonian), flash v2.5 adds hu/no/nb/vi, v3 = 70+ (adds Estonian), v4 = 90+.
const ELEVENLABS_V2 = new Set([
	"en",
	"ja",
	"zh",
	"de",
	"hi",
	"fr",
	"ko",
	"pt",
	"it",
	"es",
	"id",
	"nl",
	"tr",
	"fil",
	"pl",
	"sv",
	"bg",
	"ro",
	"ar",
	"cs",
	"el",
	"fi",
	"hr",
	"ms",
	"sk",
	"da",
	"ta",
	"uk",
	"ru",
]);
const ELEVENLABS_V25 = new Set([...ELEVENLABS_V2, "hu", "no", "nb", "vi"]);
const ELEVENLABS_V3 = new Set([
	"af",
	"ar",
	"hy",
	"as",
	"ast",
	"az",
	"be",
	"bn",
	"bs",
	"bg",
	"my",
	"yue",
	"ca",
	"ceb",
	"ny",
	"hr",
	"cs",
	"da",
	"nl",
	"en",
	"et",
	"fil",
	"fi",
	"fr",
	"gl",
	"ka",
	"de",
	"el",
	"gu",
	"ha",
	"he",
	"hi",
	"hu",
	"is",
	"id",
	"ga",
	"it",
	"ja",
	"jv",
	"kn",
	"kk",
	"ky",
	"ko",
	"lv",
	"ln",
	"lt",
	"lb",
	"mk",
	"ms",
	"ml",
	"mt",
	"zh",
	"mi",
	"mr",
	"mn",
	"ne",
	"no",
	"nb",
	"oc",
	"or",
	"ps",
	"fa",
	"pl",
	"pt",
	"pa",
	"ro",
	"ru",
	"sr",
	"sd",
	"sk",
	"sl",
	"so",
	"es",
	"sw",
	"sv",
	"tg",
	"ta",
	"te",
	"th",
	"tr",
	"uk",
	"ur",
	"uz",
	"vi",
	"cy",
	"yo",
]);
const ELEVENLABS_V4 = new Set([...ELEVENLABS_V3, "am", "ff", "kam", "lg", "ckb", "sn", "wo", "zu"]);

const DEFAULT_MODEL = "eleven_v4";
const FALLBACK_MODELS = ["eleven_v4", "eleven_v3", "eleven_multilingual_v2"];
const QUICK_MODEL = "eleven_flash_v2_5";
const LEGACY_MODEL = process.env.ELEVENLABS_MODEL_ID || "eleven_multilingual_v2";

function configuredModel(): string {
	return process.env.ELEVENLABS_MODEL_ID || DEFAULT_MODEL;
}

export function elevenLabsReads(code: string, model: string = configuredModel()): boolean {
	if (model.includes("v4")) return ELEVENLABS_V4.has(code);
	if (model.includes("v3")) return ELEVENLABS_V3.has(code);
	if (model.includes("flash") || model.includes("turbo")) return ELEVENLABS_V25.has(code);
	return ELEVENLABS_V2.has(code);
}

const refused = processWide("tts.refused", () => new Map<string, number>());
const REFUSED_MS = 3_600_000;
const PROVIDER_COOLDOWN_MS = 30_000;
const ELEVENLABS_TIMEOUT_MS = 12_000;
const EDGE_TIMEOUT_MS = 10_000;

const providerCooldowns = processWide("tts.providerCooldowns", () => ({
	elevenlabsUntil: 0,
	edgeUntil: 0,
}));

export function resetTtsFailureState(): void {
	refused.clear();
	providerCooldowns.elevenlabsUntil = 0;
	providerCooldowns.edgeUntil = 0;
	resetWikiAudioCooldown();
}

export function isNetworkFailure(error: unknown): boolean {
	const message =
		error instanceof Error
			? `${error.name} ${error.message} ${(error as { code?: unknown }).code ?? ""}`
			: String(error);
	return /\b(?:ENOTFOUND|ECONNREFUSED|EAI_AGAIN|ENETUNREACH|EHOSTUNREACH|ECONNRESET|ETIMEDOUT|UND_ERR_CONNECT_TIMEOUT)\b|fetch failed|timed out|TimeoutError|AbortError|network|getaddrinfo/i.test(
		message,
	);
}

export function elevenLabsModelsFor(code: string, now = Date.now(), quick = false): string[] {
	const first = quick ? [QUICK_MODEL, configuredModel()] : [configuredModel()];
	return [...new Set([...first, ...FALLBACK_MODELS])].filter(
		(model) => elevenLabsReads(code, model) && !((refused.get(model) ?? 0) > now),
	);
}

interface Spoken {
	data: Buffer;
	model?: string;
}

const EXT_TYPES: Record<string, string> = { mp3: "audio/mpeg", wav: "audio/wav" };

function clipEtag(key: string, bytes: number, tag: string): string {
	return `${key.slice(0, 16)}-${bytes}-${tag}`;
}

export function ttsCacheKey(request: TtsRequest): string {
	const voice = request.voice ?? "female";
	return audioKey(request.lang, request.quick ? `${voice}:quick` : voice, request.text);
}

const SAY_SPAN = /`say:\s*([^`]+)`/g;

function* spokenPhrases(): Generator<MigrationCandidate> {
	const voices: Array<"female" | "male"> = ["female", "male"];
	const seen = new Set<string>();
	const emit = function* (lang: string, text: string) {
		const trimmed = text.normalize("NFC").trim();
		if (!trimmed || seen.has(`${lang}\u0000${trimmed}`)) return;
		seen.add(`${lang}\u0000${trimmed}`);
		for (const voice of voices) yield { lang, voice, text: trimmed };
	};
	for (const [profile, info] of Object.entries(LANGUAGES)) {
		const lexicon = loadLexicon(profile);
		if (!lexicon) continue;
		for (const entry of lexicon.entries) {
			yield* emit(info.code, entryLemma(entry));
			for (const example of entry.examples) if (!example.rejected) yield* emit(info.code, exampleText(example));
		}
	}
	const active = activeLanguage().code;
	for (const card of Object.values(reviewStore.readCards())) yield* emit(active, card.sentence);
	for (const summary of chatStore.listChats()) {
		const chat = chatStore.getChat(summary.id);
		if (!chat) continue;
		for (const message of chat.messages) {
			const blocks = Array.isArray(message.content)
				? message.content
				: [{ type: "text", text: String(message.content ?? "") }];
			for (const block of blocks as Array<{ type?: string; text?: string }>) {
				if (block.type !== "text" || typeof block.text !== "string") continue;
				for (const match of block.text.matchAll(SAY_SPAN)) yield* emit(active, match[1]!);
			}
		}
	}
}

let migrated = false;

export function migrateAudioOnce(): { moved: number; matched: number } | null {
	if (migrated) return null;
	migrated = true;
	try {
		const result = migrateLegacyAudio(spokenPhrases);
		if (result.moved > 0)
			console.log(`[tts] moved ${result.moved} clips into data/audio (${result.matched} texts recovered)`);
		return result;
	} catch (error) {
		console.warn("[tts] audio migration failed:", error instanceof Error ? error.message : error);
		return null;
	}
}

function cached(key: string, lang: string): TtsClip | null {
	const hit = findAudioClip(key);
	if (!hit) return null;
	if (hit.tier === "elevenlabs" && !elevenLabsReads(lang, hit.model ?? LEGACY_MODEL)) return null;
	const ext = hit.file.endsWith(".wav") ? "wav" : "mp3";
	return {
		file: hit.absolute,
		contentType: EXT_TYPES[ext] ?? "audio/mpeg",
		tier: "cache",
		bytes: hit.bytes,
		etag: clipEtag(key, hit.bytes, hit.tier),
	};
}

function envFor(name: string, code: string): string | undefined {
	return process.env[`${name}_${code.toUpperCase()}`] || process.env[name] || undefined;
}

export function elevenLabsVoiceFor(voice: string | undefined, code: string): string | undefined {
	const custom = voice && voice !== "male" && voice !== "female" && !isEdgeVoiceName(voice) ? voice : undefined;
	return custom ?? envFor("ELEVENLABS_VOICE_ID", code) ?? DEFAULT_ELEVENLABS_VOICE[code];
}

export function latestElevenLabsModel(): string {
	return configuredModel();
}

export async function elevenLabs(request: TtsRequest, lang: LanguageInfo): Promise<Spoken | null> {
	if (providerCooldowns.elevenlabsUntil > Date.now()) return null;
	const key = keyValue("ELEVENLABS_API_KEY");
	const models = key ? elevenLabsModelsFor(lang.code, Date.now(), request.quick) : [];
	if (!key || models.length === 0) return null;
	const voice = elevenLabsVoiceFor(request.voice, lang.code);
	if (!voice) return null;
	const settings =
		request.style === "dialogue"
			? { stability: 0.45, similarity_boost: 0.75, style: 0.4, use_speaker_boost: true }
			: { stability: 0.65, similarity_boost: 0.75, style: 0.15, use_speaker_boost: true };
	let last: Error | null = null;
	for (const model of models) {
		let response: Response;
		try {
			response = await fetch(
				`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voice)}?output_format=mp3_44100_128`,
				{
					method: "POST",
					headers: { "xi-api-key": key, "content-type": "application/json", accept: "audio/mpeg" },
					body: JSON.stringify({
						text: request.text,
						model_id: model,
						// ElevenLabs multilingual v2 rejects language_code and infers the language; v3/v4 accept it.
						...(model.includes("multilingual") ? {} : { language_code: lang.code }),
						voice_settings: settings,
					}),
					signal: AbortSignal.timeout(ELEVENLABS_TIMEOUT_MS),
				},
			);
		} catch (error) {
			if (isNetworkFailure(error)) {
				providerCooldowns.elevenlabsUntil = Date.now() + PROVIDER_COOLDOWN_MS;
				throw error;
			}
			last = error instanceof Error ? error : new Error(String(error));
			continue;
		}
		if (response.ok) {
			const data = Buffer.from(await response.arrayBuffer());
			recordVoiceUsage({
				service: "elevenlabs-tts",
				feature: "voice",
				model,
				characters: request.text.length,
				topic: request.text,
			});
			return { data, model };
		}
		const body = redactSecrets(await response.text());
		last = new Error(`ElevenLabs ${model} ${response.status}: ${body.slice(0, 200)}`);
		// ElevenLabs answers 404 "voice_not_found" for a voice the account lacks: every model would refuse it, and the model itself is fine.
		if (body.includes("voice_not_found")) break;
		if (response.status >= 400 && response.status < 500 && response.status !== 429) {
			refused.set(model, Date.now() + REFUSED_MS);
		}
	}
	throw last ?? new Error("ElevenLabs: no model");
}

// msedge-tts rate 1.0 reads slower than native Slovak; +15% brings it close to natural pace.
const EDGE_RATE = "+15%";

// Microsoft Edge TTS periodically drops Estonian streams without sending turn.end (~3 s hang-up); retrying transient drops recovers them.
const EDGE_ATTEMPTS = 4;
const EDGE_RETRY_PAUSE_MS = 300;

export async function withRetries<T>(
	run: () => Promise<T>,
	attempts: number,
	pauseMs: number,
	shouldRetry: (error: unknown) => boolean = () => true,
): Promise<T> {
	let last: unknown;
	for (let attempt = 0; attempt < attempts; attempt++) {
		if (attempt > 0) await new Promise((resolve) => setTimeout(resolve, pauseMs * attempt));
		try {
			return await run();
		} catch (error) {
			last = error;
			if (!shouldRetry(error)) break;
		}
	}
	throw last;
}

async function edge(request: TtsRequest, lang: LanguageInfo): Promise<Spoken | null> {
	if (providerCooldowns.edgeUntil > Date.now()) return null;
	const explicit =
		isEdgeVoiceName(request.voice) && request.voice.toLowerCase().startsWith(`${lang.code.toLowerCase()}-`)
			? request.voice
			: undefined;
	const male = request.voice === "male" || (request.voice !== "female" && request.gender === "male");
	const voice = explicit ?? lang.edgeVoices[male ? 1 : 0] ?? lang.edgeVoices[0];
	if (!voice) return null;
	try {
		return await withRetries(
			() => edgeOnce(request.text, voice),
			EDGE_ATTEMPTS,
			EDGE_RETRY_PAUSE_MS,
			(error) => !isNetworkFailure(error),
		);
	} catch (error) {
		providerCooldowns.edgeUntil = Date.now() + PROVIDER_COOLDOWN_MS;
		throw error;
	}
}

async function edgeOnce(text: string, voice: string): Promise<Spoken | null> {
	const { MsEdgeTTS, OUTPUT_FORMAT } = await import("msedge-tts");
	const tts = new MsEdgeTTS();
	try {
		await tts.setMetadata(voice, OUTPUT_FORMAT.AUDIO_24KHZ_96KBITRATE_MONO_MP3);
		const { audioStream } = tts.toStream(escapeXml(text), { rate: EDGE_RATE });
		const chunks: Buffer[] = [];
		await new Promise<void>((resolve, reject) => {
			const timer = setTimeout(() => reject(new Error("Edge TTS timed out")), EDGE_TIMEOUT_MS);
			audioStream.on("data", (chunk: Buffer) => chunks.push(chunk));
			audioStream.on("end", () => {
				clearTimeout(timer);
				resolve();
			});
			audioStream.on("error", (error: Error) => {
				clearTimeout(timer);
				reject(error);
			});
		});
		const audio = Buffer.concat(chunks);
		return audio.length > 0 ? { data: audio } : null;
	} finally {
		tts.close();
	}
}

async function piper(request: TtsRequest, lang: LanguageInfo): Promise<Spoken | null> {
	const bin = process.env.PIPER_PATH;
	const model = envFor("PIPER_MODEL", lang.code);
	if (!bin || !model) return null;
	const outputFile = path.join(os.tmpdir(), `lanna-piper-${process.pid}-${Date.now()}.wav`);
	await new Promise<void>((resolve, reject) => {
		const child = spawn(bin, ["--model", model, "--output_file", outputFile], { stdio: ["pipe", "ignore", "pipe"] });
		let stderrOutput = "";
		child.stderr.on("data", (chunk) => (stderrOutput += String(chunk)));
		child.on("error", reject);
		child.on("close", (code) =>
			code === 0 ? resolve() : reject(new Error(`piper exited ${code}: ${stderrOutput.slice(-200)}`)),
		);
		child.stdin.end(request.text);
	});
	try {
		return { data: await fs.promises.readFile(outputFile) };
	} finally {
		await fs.promises.rm(outputFile, { force: true });
	}
}

function escapeXml(text: string): string {
	return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

const TIERS: Array<{
	tier: TtsTier;
	ext: "mp3" | "wav";
	run: (request: TtsRequest, lang: LanguageInfo) => Promise<Spoken | null>;
}> = [
	{ tier: "elevenlabs", ext: "mp3", run: elevenLabs },
	{ tier: "edge", ext: "mp3", run: edge },
	{ tier: "piper", ext: "wav", run: piper },
];

export async function synthesize(request: TtsRequest): Promise<TtsClip | null> {
	const lang = voiceLanguage(request.lang) ?? [activeLanguage()].find((candidate) => candidate.code === request.lang);
	if (!lang) throw new Error(`unsupported language "${request.lang}"`);
	migrateAudioOnce();
	const key = ttsCacheKey(request);
	if (request.prefer === "elevenlabs" && !request.skip?.includes("elevenlabs")) {
		const preferred = await once(`${key}|prefer`, () => elevenLabsFirst(request, lang, key));
		if (preferred) return preferred;
	}
	if (lang.code === "sk" && (request.voice === undefined || request.voice === "female")) {
		const wiki = await wikiClip("slovak", lang.code, request.text);
		if (wiki) {
			return {
				file: wiki.file,
				contentType: "audio/mpeg",
				tier: "wiki",
				bytes: wiki.bytes,
				etag: clipEtag(wiki.key, wiki.bytes, "wiki"),
			};
		}
	}
	const hit = cached(key, lang.code);
	if (hit) return hit;
	return once(`${key}|${request.skip?.join(",") ?? ""}`, () => synthesizeFresh(request, lang, key));
}

const inFlight = processWide("tts.inFlight", () => new Map<string, Promise<TtsClip | null>>());

function once(job: string, run: () => Promise<TtsClip | null>): Promise<TtsClip | null> {
	const pending = inFlight.get(job);
	if (pending) return pending;
	const made = run().finally(() => inFlight.delete(job));
	inFlight.set(job, made);
	return made;
}

export function keptByElevenLabs(key: string, code: string): boolean {
	const hit = findAudioClip(key);
	return hit?.tier === "elevenlabs" && elevenLabsReads(code, hit.model ?? LEGACY_MODEL);
}

async function elevenLabsFirst(request: TtsRequest, lang: LanguageInfo, key: string): Promise<TtsClip | null> {
	if (keptByElevenLabs(key, lang.code)) return cached(key, lang.code);
	const shared = await sharedClip(lang.id, lang.code, request.voice ?? "female", request.text);
	if (shared) {
		const hit = findAudioClip(key);
		const bytes = hit?.bytes;
		return {
			file: shared.file,
			contentType: "audio/mpeg",
			tier: "elevenlabs",
			...(bytes !== undefined ? { bytes, etag: clipEtag(key, bytes, "elevenlabs") } : {}),
		};
	}
	try {
		const spoken = await elevenLabs(request, lang);
		if (!spoken || spoken.data.length === 0) return null;
		const replaced = findAudioClip(key);
		if (replaced) setAsideAudioClip(replaced);
		const stored = storeAudioClip({
			key,
			lang: lang.code,
			voice: request.voice ?? "female",
			tier: "elevenlabs",
			text: request.text,
			ext: "mp3",
			data: spoken.data,
			...(spoken.model ? { model: spoken.model } : {}),
		});
		return {
			file: stored.absolute,
			contentType: "audio/mpeg",
			tier: "elevenlabs",
			bytes: stored.bytes,
			etag: clipEtag(key, stored.bytes, "elevenlabs"),
		};
	} catch (error) {
		console.warn("[tts] elevenlabs failed, falling through:", error instanceof Error ? error.message : error);
		return null;
	}
}

async function synthesizeFresh(request: TtsRequest, lang: LanguageInfo, key: string): Promise<TtsClip | null> {
	for (const { tier, ext, run } of TIERS) {
		if (request.skip?.includes(tier)) continue;
		try {
			const spoken = await run(request, lang);
			if (spoken && spoken.data.length > 0) {
				const stored = storeAudioClip({
					key,
					lang: lang.code,
					voice: request.voice ?? "female",
					tier,
					text: request.text,
					ext,
					data: spoken.data,
					...(spoken.model ? { model: spoken.model } : {}),
				});
				return {
					file: stored.absolute,
					contentType: EXT_TYPES[ext] ?? "audio/mpeg",
					tier,
					bytes: stored.bytes,
					etag: clipEtag(key, stored.bytes, tier),
				};
			}
		} catch (error) {
			console.warn(`[tts] ${tier} failed, falling through:`, error instanceof Error ? error.message : error);
		}
	}
	return null;
}

const BYTE_CACHE_MAX_ENTRIES = 128;
const BYTE_CACHE_MAX_BYTES = 8 * 1024 * 1024;

interface ByteCacheState {
	entries: Map<string, Buffer>;
	totalBytes: number;
}

const byteCache = processWide<ByteCacheState>("tts.byteCache", () => ({
	entries: new Map<string, Buffer>(),
	totalBytes: 0,
}));

export async function readTtsClipBytes(clip: TtsClip): Promise<Buffer> {
	const cacheKey = `${clip.file}|${clip.etag ?? clip.bytes ?? ""}`;
	const existing = byteCache.entries.get(cacheKey);
	if (existing) {
		byteCache.entries.delete(cacheKey);
		byteCache.entries.set(cacheKey, existing);
		return existing;
	}
	const data = await fs.promises.readFile(clip.file);
	if (data.length <= BYTE_CACHE_MAX_BYTES / 4) {
		byteCache.entries.set(cacheKey, data);
		byteCache.totalBytes += data.length;
		while (byteCache.entries.size > BYTE_CACHE_MAX_ENTRIES || byteCache.totalBytes > BYTE_CACHE_MAX_BYTES) {
			const oldestKey = byteCache.entries.keys().next().value;
			if (oldestKey === undefined) break;
			const evicted = byteCache.entries.get(oldestKey);
			byteCache.entries.delete(oldestKey);
			if (evicted) byteCache.totalBytes -= evicted.length;
		}
	}
	return data;
}

export function ttsTiers(): Record<TtsTier, boolean> {
	return {
		elevenlabs: !!keyValue("ELEVENLABS_API_KEY"),
		edge: true,
		piper: !!process.env.PIPER_PATH && (!!process.env.PIPER_MODEL_SK || !!process.env.PIPER_MODEL),
	};
}
