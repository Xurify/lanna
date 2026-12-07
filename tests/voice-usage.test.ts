import assert from "node:assert/strict";
import test, { after } from "node:test";
import * as fs from "node:fs";
import path from "node:path";
import * as os from "node:os";
import type { VoiceUsageEntry } from "../src/core/voice-usage.ts";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lanna-voice-usage-"));
process.env.LANNA_DATA_DIR = dir;

const { PATHS } = await import("../config.ts");
const { emptyRealtimeTokens } = await import("../src/core/voice-usage.ts");
const { voiceCost } = await import("../src/server/voice-prices.ts");
const { parseClientVoiceUsage, readVoiceUsage, recordVoiceUsage, voiceSpend, wavSeconds } =
	await import("../src/server/voice-usage.ts");
const { usageReport } = await import("../src/server/usage-report.ts");

after(() => fs.rmSync(dir, { recursive: true, force: true }));

const at = "2026-12-07T10:00:00.000Z";
const close = (actual: number, expected: number) =>
	assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} ≠ ${expected}`);

test("voiceCost prices each service by its own unit", () => {
	close(voiceCost({ at, service: "phonic", feature: "live", model: "phonic", seconds: 120 }), 0.14);
	close(voiceCost({ at, service: "elevenlabs-tts", feature: "voice", model: "eleven_v4", characters: 1000 }), 0.08);
	close(
		voiceCost({ at, service: "elevenlabs-tts", feature: "voice", model: "eleven_flash_v2_5", characters: 1000 }),
		0.04,
	);
	close(voiceCost({ at, service: "elevenlabs-stt", feature: "watch", model: "scribe_v3", seconds: 3600 }), 0.2);
	close(voiceCost({ at, service: "deepgram", feature: "speech", model: "nova-3", seconds: 60 }), 0.0043);
	close(
		voiceCost({ at, service: "deepgram", feature: "dictation", model: "nova-3", seconds: 60, streaming: true }),
		0.0048,
	);
});

test("Groq is billed at least 10 seconds per request", () => {
	const short = voiceCost({ at, service: "groq-stt", feature: "speech", model: "whisper-large-v3-turbo", seconds: 2 });
	close(short, (10 / 3600) * 0.04);
});

test("OpenAI Realtime is priced from its reported tokens, transcription included", () => {
	const tokens = { ...emptyRealtimeTokens(), audioIn: 1_000_000, audioOut: 1_000_000, transcribeIn: 1_000_000 };
	close(
		voiceCost({ at, service: "openai-realtime", feature: "live", model: "gpt-realtime-2.1", seconds: 60, tokens }),
		32 + 64 + 2.5,
	);
	assert.equal(
		voiceCost({ at, service: "openai-realtime", feature: "live", model: "gpt-realtime-2.1", seconds: 60 }),
		0,
	);
});

test("wavSeconds reads the header's byte rate", () => {
	const audio = new Uint8Array(44 + 32_000 * 3);
	const view = new DataView(audio.buffer);
	view.setUint32(0, 0x52494646, false);
	view.setUint32(28, 32_000, true);
	assert.equal(wavSeconds(audio), 3);
	assert.equal(wavSeconds(new Uint8Array(64_000)), 2);
});

test("parseClientVoiceUsage accepts only calls the browser holds the socket for, clamped", () => {
	assert.deepEqual(parseClientVoiceUsage({ service: "phonic", feature: "live", model: "phonic", seconds: 90 }), {
		service: "phonic",
		feature: "live",
		model: "phonic",
		seconds: 90,
	});
	assert.equal(parseClientVoiceUsage({ service: "elevenlabs-tts", feature: "voice", model: "x", seconds: 1 }), null);
	assert.equal(parseClientVoiceUsage({ service: "phonic", feature: "live", model: "phonic", seconds: -1 }), null);
	assert.equal(
		parseClientVoiceUsage({ service: "phonic", feature: "live", model: "phonic", seconds: 1e9 })?.seconds,
		4 * 3600,
	);
	assert.equal(
		parseClientVoiceUsage({ service: "openai-realtime", feature: "live", model: "gpt-realtime-2.1", seconds: 5 }),
		null,
	);
	const openai = parseClientVoiceUsage({
		service: "openai-realtime",
		feature: "live",
		model: "gpt-realtime-2.1",
		seconds: 5,
		tokens: { audioIn: 600.4 },
	});
	assert.equal(openai?.service === "openai-realtime" && openai.tokens.audioIn, 600);
});

test("voiceSpend totals every entry, keeps library clips out of the history", () => {
	const entries: VoiceUsageEntry[] = [
		{
			at: "2026-11-01T00:00:00.000Z",
			service: "elevenlabs-tts",
			feature: "voice",
			model: "eleven_v3",
			characters: 500,
			fromLibrary: true,
		},
		{ at: "2026-12-01T00:00:00.000Z", service: "phonic", feature: "live", model: "phonic", seconds: 60 },
		{ at: "2026-12-02T00:00:00.000Z", service: "phonic", feature: "live", model: "phonic", seconds: 30 },
	];
	const spend = voiceSpend(entries);
	close(spend.totalUsd, 0.04 + 0.07 + 0.035);
	assert.equal(spend.history.length, 2);
	assert.equal(spend.history[0]!.at, "2026-12-02T00:00:00.000Z");
	assert.equal(spend.since, "2026-12-01T00:00:00.000Z");
	assert.deepEqual(spend.library, { clips: 1, characters: 500, usd: 0.04 });
	assert.equal(spend.byService[0]!.service, "phonic");
	assert.equal(spend.byService[0]!.uses, 2);
	assert.equal(spend.byService[0]!.seconds, 90);
});

test("the ledger starts from the audio library, then appends, and the report counts it", () => {
	const audioDir = PATHS.audio;
	fs.mkdirSync(audioDir, { recursive: true });
	fs.writeFileSync(
		path.join(audioDir, "index.jsonl"),
		`${JSON.stringify({ key: "k1", lang: "sk", voice: "female", tier: "elevenlabs", model: "eleven_v3", text: "Dobrý deň", file: "sk/female/a.mp3", bytes: 10, createdAt: "2026-11-02T00:00:00.000Z" })}\n`,
	);
	const ledger = path.join(PATHS.base, "voice-usage.jsonl");
	fs.rmSync(ledger, { force: true });
	recordVoiceUsage({ service: "deepgram", feature: "dictation", model: "nova-3", seconds: 60, streaming: true, at });
	const entries = readVoiceUsage();
	assert.equal(entries.length, 2);
	assert.equal(entries[0]!.fromLibrary, true);
	assert.equal(entries[0]!.characters, "Dobrý deň".length);
	recordVoiceUsage({ service: "phonic", feature: "live", model: "phonic", seconds: 60, at });
	assert.equal(readVoiceUsage().length, 3);
	const report = usageReport(new Date(at));
	close(report.voiceUsd ?? 0, voiceSpend(readVoiceUsage()).totalUsd);
	assert.ok(report.totalUsd >= (report.voiceUsd ?? 0));
	assert.ok(report.byMonth.some((m) => m.month === "2026-12" && m.usd > 0));
});

test("a call keeps its topic on one line, trimmed to the cap", () => {
	const long = "Dobrý deň, ".repeat(30);
	const parsed = parseClientVoiceUsage({
		service: "phonic",
		feature: "live",
		model: "phonic",
		seconds: 60,
		topic: "At\n the  café",
	});
	assert.equal(parsed?.topic, "At the café");
	assert.equal(
		parseClientVoiceUsage({ service: "phonic", feature: "live", model: "phonic", seconds: 60, topic: " " })?.topic,
		undefined,
	);
	recordVoiceUsage({
		service: "elevenlabs-tts",
		feature: "voice",
		model: "eleven_v4",
		characters: long.length,
		topic: long,
	});
	const topic = readVoiceUsage().at(-1)?.topic ?? "";
	assert.equal(topic.length, 120);
	assert.ok(topic.endsWith("…"));
});
