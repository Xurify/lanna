/**
 * The voice ledger: one line per paid voice call in <data>/voice-usage.jsonl,
 * shared by every language profile because the bill is. Units only; the
 * spending report prices them with src/server/voice-prices.ts. The first
 * time the ledger is opened it starts with the ElevenLabs clips already in
 * the audio library, so spoken clips made before tracking still count.
 */

import fs from "node:fs";
import path from "node:path";
import { PATHS } from "../../config.ts";
import {
	emptyRealtimeTokens,
	type ClientVoiceUsage,
	type RealtimeTokens,
	type VoiceSpend,
	type VoiceSpendLine,
	type VoiceUsageEntry,
	VOICE_FEATURES,
	VOICE_SERVICES,
	voiceTopic,
} from "../core/voice-usage.ts";
import { listAudioClips } from "../store/corpus.ts";
import { VOICE_RATE_SOURCES, VOICE_RATES_AS_OF, voiceCost } from "./voice-prices.ts";

const LEDGER = () => path.join(PATHS.base, "voice-usage.jsonl");
const HISTORY_CAP = 500;
const MAX_CALL_SECONDS = 4 * 3600;
const MAX_TOKENS = 50_000_000;

function startLedger(file: string): void {
	if (fs.existsSync(file)) return;
	const lines = listAudioClips()
		.filter((clip) => clip.tier === "elevenlabs" && clip.text)
		.sort((a, b) => a.createdAt.localeCompare(b.createdAt))
		.map((clip) =>
			JSON.stringify({
				at: clip.createdAt,
				service: "elevenlabs-tts",
				feature: "voice",
				model: clip.model ?? "eleven_multilingual_v2",
				characters: clip.text!.length,
				fromLibrary: true,
				topic: voiceTopic(clip.text),
			} satisfies VoiceUsageEntry),
		);
	fs.mkdirSync(path.dirname(file), { recursive: true });
	fs.writeFileSync(file, lines.length ? `${lines.join("\n")}\n` : "");
}

export function recordVoiceUsage(entry: Omit<VoiceUsageEntry, "at"> & { at?: string }): void {
	try {
		const file = LEDGER();
		startLedger(file);
		const topic = voiceTopic(entry.topic);
		const line: VoiceUsageEntry = { at: entry.at ?? new Date().toISOString(), ...entry, topic };
		if (!topic) delete line.topic;
		fs.appendFileSync(file, `${JSON.stringify(line)}\n`);
	} catch (error) {
		console.warn("voice usage not recorded:", error instanceof Error ? error.message : error);
	}
}

function parseVoiceUsageLines(raw: string): VoiceUsageEntry[] {
	return raw.split("\n").flatMap((line) => {
		if (!line.trim()) return [];
		try {
			const entry = JSON.parse(line) as VoiceUsageEntry;
			return VOICE_SERVICES.includes(entry.service) ? [entry] : [];
		} catch {
			return [];
		}
	});
}

export function readVoiceUsage(): VoiceUsageEntry[] {
	const file = LEDGER();
	try {
		startLedger(file);
		return parseVoiceUsageLines(fs.readFileSync(file, "utf-8"));
	} catch {
		return [];
	}
}

export async function readVoiceUsageAsync(): Promise<VoiceUsageEntry[]> {
	const file = LEDGER();
	try {
		const raw = await fs.promises.readFile(file, "utf-8");
		return parseVoiceUsageLines(raw);
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === "ENOENT") {
			try {
				startLedger(file);
				const raw = await fs.promises.readFile(file, "utf-8");
				return parseVoiceUsageLines(raw);
			} catch {
				return [];
			}
		}
		return [];
	}
}

const round = (n: number) => Math.round(n * 10000) / 10000;

export function voiceSpend(entries: VoiceUsageEntry[]): VoiceSpend {
	const lines = new Map<VoiceUsageEntry["service"], VoiceSpendLine>();
	let total = 0;
	const priced = entries.map((entry) => ({ ...entry, usd: voiceCost(entry) }));
	for (const entry of priced) {
		total += entry.usd;
		const line = lines.get(entry.service) ?? { service: entry.service, usd: 0, uses: 0, seconds: 0, characters: 0 };
		line.usd += entry.usd;
		line.uses++;
		line.seconds += entry.seconds ?? 0;
		line.characters += entry.characters ?? 0;
		lines.set(entry.service, line);
	}
	const newestFirst = priced.sort((a, b) => b.at.localeCompare(a.at));
	const tracked = newestFirst.filter((entry) => !entry.fromLibrary);
	const library = { clips: 0, characters: 0, usd: 0 };
	for (const entry of newestFirst) {
		if (!entry.fromLibrary) continue;
		library.clips++;
		library.characters += entry.characters ?? 0;
		library.usd += entry.usd;
	}
	return {
		totalUsd: round(total),
		since: tracked.at(-1)?.at ?? null,
		byService: [...lines.values()]
			.map((line) => ({ ...line, usd: round(line.usd), seconds: Math.round(line.seconds) }))
			.sort((a, b) => b.usd - a.usd),
		history: tracked.slice(0, HISTORY_CAP).map((entry) => ({ ...entry, usd: round(entry.usd) })),
		historyTotal: tracked.length,
		library: { ...library, usd: round(library.usd) },
		ratesAsOf: VOICE_RATES_AS_OF,
		sources: VOICE_RATE_SOURCES,
	};
}

/** A 16-bit PCM WAV's length from its header's byte rate; 16 kHz mono when the header is missing. */
export function wavSeconds(audio: Uint8Array): number {
	const view = new DataView(audio.buffer, audio.byteOffset, audio.byteLength);
	const isRiff = audio.byteLength >= 44 && view.getUint32(0, false) === 0x52494646;
	const byteRate = isRiff ? view.getUint32(28, true) : 0;
	const payload = Math.max(0, audio.byteLength - (isRiff ? 44 : 0));
	return payload / (byteRate > 0 ? byteRate : 32_000);
}

function count(value: unknown, max: number): number | null {
	if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return null;
	return Math.min(value, max);
}

function tokensFrom(value: unknown): RealtimeTokens | null {
	if (!value || typeof value !== "object") return null;
	const raw = value as Record<string, unknown>;
	const tokens = emptyRealtimeTokens();
	for (const key of Object.keys(tokens) as Array<keyof RealtimeTokens>) {
		const n = count(raw[key] ?? 0, MAX_TOKENS);
		if (n === null) return null;
		tokens[key] = Math.round(n);
	}
	return tokens;
}

/** The browser's report of a call it held the socket for, or null when it is not one. */
export function parseClientVoiceUsage(body: unknown): ClientVoiceUsage | null {
	if (!body || typeof body !== "object") return null;
	const raw = body as Record<string, unknown>;
	const seconds = count(raw.seconds, MAX_CALL_SECONDS);
	const model = typeof raw.model === "string" ? raw.model.slice(0, 80) : "";
	if (seconds === null || !model || !VOICE_FEATURES.includes(raw.feature as never)) return null;
	const topic = typeof raw.topic === "string" ? voiceTopic(raw.topic) : undefined;
	const about = topic ? { topic } : {};
	if (raw.service === "phonic" && raw.feature === "live")
		return { service: "phonic", feature: "live", model, seconds, ...about };
	if (raw.service === "openai-realtime" && raw.feature === "live") {
		const tokens = tokensFrom(raw.tokens);
		return tokens ? { service: "openai-realtime", feature: "live", model, seconds, tokens, ...about } : null;
	}
	if (raw.service === "deepgram" && raw.feature === "dictation")
		return { service: "deepgram", feature: "dictation", model, seconds, streaming: true, ...about };
	return null;
}
