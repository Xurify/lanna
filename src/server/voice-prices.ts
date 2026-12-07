import type { VoiceUsageEntry } from "../core/voice-usage.ts";

/** The day every rate below was read off its provider's page. */
export const VOICE_RATES_AS_OF = "2026-12-07";

export const VOICE_RATES = {
	// https://phonic.ai/pricing: Starter plan, no monthly minimum (Pro is $0.065 with a $200 monthly minimum).
	phonicPerMinute: 0.07,
	// https://developers.openai.com/api/docs/models/gpt-realtime-2.1: USD per 1M tokens.
	openaiRealtimePerMillion: {
		audioIn: 32,
		audioInCached: 0.4,
		textIn: 4,
		textInCached: 0.4,
		audioOut: 64,
		textOut: 24,
	},
	// https://developers.openai.com/api/docs/pricing (Transcription): gpt-4o-transcribe, USD per 1M tokens.
	openaiTranscribePerMillion: { input: 2.5, output: 10 },
	// https://elevenlabs.io/pricing/api: pay-as-you-go API, USD per 1,000 characters.
	elevenLabsTtsPer1kChars: { standard: 0.08, flash: 0.04 },
	// https://elevenlabs.io/pricing/api: Scribe v3 batch, USD per audio hour.
	elevenLabsSttPerHour: 0.2,
	// https://deepgram.com/pricing: Nova-3 monolingual pay-as-you-go. Streaming is the page's promotional rate (regular $0.0077), no end date shown.
	deepgramPerMinute: { prerecorded: 0.0043, streaming: 0.0048 },
	// https://console.groq.com/docs/speech-to-text: whisper-large-v3-turbo, billed with a 10-second minimum per request.
	groqWhisperPerHour: 0.04,
	groqMinimumSeconds: 10,
} as const;

export const VOICE_RATE_SOURCES: Record<VoiceUsageEntry["service"], string> = {
	phonic: "https://phonic.ai/pricing",
	"openai-realtime": "https://developers.openai.com/api/docs/pricing",
	"elevenlabs-tts": "https://elevenlabs.io/pricing/api",
	"elevenlabs-stt": "https://elevenlabs.io/pricing/api",
	deepgram: "https://deepgram.com/pricing",
	"groq-stt": "https://console.groq.com/docs/speech-to-text",
};

const perMillion = (tokens: number, usd: number) => (tokens / 1_000_000) * usd;

export function voiceCost(entry: VoiceUsageEntry): number {
	const seconds = Math.max(0, entry.seconds ?? 0);
	switch (entry.service) {
		case "phonic":
			return (seconds / 60) * VOICE_RATES.phonicPerMinute;
		case "openai-realtime": {
			const t = entry.tokens;
			if (!t) return 0;
			const r = VOICE_RATES.openaiRealtimePerMillion;
			const s = VOICE_RATES.openaiTranscribePerMillion;
			return (
				perMillion(t.audioIn, r.audioIn) +
				perMillion(t.audioInCached, r.audioInCached) +
				perMillion(t.textIn, r.textIn) +
				perMillion(t.textInCached, r.textInCached) +
				perMillion(t.audioOut, r.audioOut) +
				perMillion(t.textOut, r.textOut) +
				perMillion(t.transcribeIn, s.input) +
				perMillion(t.transcribeOut, s.output)
			);
		}
		case "elevenlabs-tts": {
			const rate = /flash|turbo/i.test(entry.model)
				? VOICE_RATES.elevenLabsTtsPer1kChars.flash
				: VOICE_RATES.elevenLabsTtsPer1kChars.standard;
			return ((entry.characters ?? 0) / 1000) * rate;
		}
		case "elevenlabs-stt":
			return (seconds / 3600) * VOICE_RATES.elevenLabsSttPerHour;
		case "deepgram":
			return (
				(seconds / 60) *
				(entry.streaming ? VOICE_RATES.deepgramPerMinute.streaming : VOICE_RATES.deepgramPerMinute.prerecorded)
			);
		case "groq-stt":
			return (Math.max(seconds, VOICE_RATES.groqMinimumSeconds) / 3600) * VOICE_RATES.groqWhisperPerHour;
	}
}
