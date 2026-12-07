/**
 * Paid voice calls (Live talk, speech-to-text, spoken clips, dictation):
 * what each call used, kept as units (seconds, characters, tokens) so the
 * spending report can price them at read time from the dated rate table in
 * src/server/voice-prices.ts. Shared by the server ledger, the browser
 * reporters and Settings → Spending.
 */

export const VOICE_SERVICES = [
	"phonic",
	"openai-realtime",
	"elevenlabs-tts",
	"elevenlabs-stt",
	"deepgram",
	"groq-stt",
] as const;
export type VoiceService = (typeof VOICE_SERVICES)[number];

export const VOICE_FEATURES = ["live", "speech", "pronounce", "watch", "voice", "dictation"] as const;
export type VoiceFeature = (typeof VOICE_FEATURES)[number];

/** Token counts an OpenAI Realtime call reports: its own `response.done` usage plus the transcription of the learner's turns. */
export interface RealtimeTokens {
	audioIn: number;
	audioInCached: number;
	textIn: number;
	textInCached: number;
	audioOut: number;
	textOut: number;
	transcribeIn: number;
	transcribeOut: number;
}

export interface VoiceUsageEntry {
	at: string;
	service: VoiceService;
	feature: VoiceFeature;
	model: string;
	seconds?: number;
	characters?: number;
	tokens?: RealtimeTokens;
	/** Deepgram streams (dictation) and prerecorded files are priced differently. */
	streaming?: boolean;
	/** Counted from the audio library's clips, made before this ledger existed. */
	fromLibrary?: boolean;
	/** What the call was about: the Live talk scene, the sentence spoken or heard, the video's title. */
	topic?: string;
}

/** What the browser may report: only the calls it holds the socket for. */
export type ClientVoiceUsage = (
	| { service: "phonic"; feature: "live"; model: string; seconds: number }
	| { service: "openai-realtime"; feature: "live"; model: string; seconds: number; tokens: RealtimeTokens }
	| { service: "deepgram"; feature: "dictation"; model: string; seconds: number; streaming: true }
) & { topic?: string };

export const VOICE_TOPIC_MAX = 120;

export function voiceTopic(text: string | undefined | null): string | undefined {
	const flat = (text ?? "").replace(/\s+/g, " ").trim();
	if (!flat) return undefined;
	return flat.length > VOICE_TOPIC_MAX ? `${flat.slice(0, VOICE_TOPIC_MAX - 1).trimEnd()}…` : flat;
}

export interface VoiceSpendLine {
	service: VoiceService;
	usd: number;
	uses: number;
	seconds: number;
	characters: number;
}

export interface VoiceHistoryEntry extends VoiceUsageEntry {
	usd: number;
}

export interface VoiceSpend {
	totalUsd: number;
	/** When tracking began: the first tracked call, or null before any. */
	since: string | null;
	byService: VoiceSpendLine[];
	/** Newest first, capped, without the audio library's earlier clips; the totals above count every entry. */
	history: VoiceHistoryEntry[];
	historyTotal: number;
	/** ElevenLabs clips made before the ledger began, counted from the audio library. */
	library: { clips: number; characters: number; usd: number };
	ratesAsOf: string;
	sources: Record<VoiceService, string>;
}

export function emptyRealtimeTokens(): RealtimeTokens {
	return {
		audioIn: 0,
		audioInCached: 0,
		textIn: 0,
		textInCached: 0,
		audioOut: 0,
		textOut: 0,
		transcribeIn: 0,
		transcribeOut: 0,
	};
}
