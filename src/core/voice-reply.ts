export const SPEAKING_RMS = 0.02;

export type VoiceSttEngine = "elevenlabs" | "deepgram" | "groq";
export type VoiceSttEngineChoice = "auto" | VoiceSttEngine;
export type VoiceTtsEngineChoice = "auto" | "elevenlabs" | "edge";
export type VoiceMicLanguage = "auto" | "en" | "target";

export const VOICE_TTS_ENGINE_STORAGE_KEY = "lanna-voice-tts-engine";
export const VOICE_STT_ENGINE_STORAGE_KEY = "lanna-voice-stt-engine";

// Deepgram Nova-3 multilingual code-switching ("language=multi") covers these ISO 639-1 codes (Deepgram docs).
const DEEPGRAM_MULTI_CODES = new Set(["en", "es", "fr", "de", "hi", "ru", "pt", "ja", "it", "nl"]);

export function resolveDictationEngine(
	preferred: VoiceSttEngineChoice,
	available: readonly VoiceSttEngine[],
): VoiceSttEngine | null {
	if (preferred !== "auto") return available.includes(preferred) ? preferred : null;
	if (available.includes("deepgram")) return "deepgram";
	if (available.includes("elevenlabs")) return "elevenlabs";
	if (available.includes("groq")) return "groq";
	return null;
}

export function sttLanguageFor(mode: VoiceMicLanguage, targetCode: string, engine: VoiceSttEngine): string {
	if (mode === "en") return "en";
	if (mode === "target") return targetCode;
	if (engine === "deepgram") return DEEPGRAM_MULTI_CODES.has(targetCode) ? "multi" : targetCode;
	return "auto";
}
