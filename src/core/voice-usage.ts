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

// OpenAI Realtime reports its usage on each response.done event.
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
	// Deepgram prices streaming and prerecorded audio differently.
	streaming?: boolean;
	fromLibrary?: boolean;
	topic?: string;
}

export type ClientVoiceUsage = (
	| { service: "phonic"; feature: "live"; model: string; seconds: number }
	| { service: "openai-realtime"; feature: "live"; model: string; seconds: number; tokens: RealtimeTokens }
	| { service: "deepgram"; feature: "dictation"; model: string; seconds: number; streaming: true }
) & { topic?: string };

const VOICE_TOPIC_MAX = 120;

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
	since: string | null;
	byService: VoiceSpendLine[];
	history: VoiceHistoryEntry[];
	historyTotal: number;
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
