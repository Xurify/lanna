import { keyValue } from "./keys.ts";

export type SttEngine = "elevenlabs" | "deepgram" | "groq";

export const sttScript = () => (process.env.NODE_ENV !== "production" ? process.env.LANNA_STT_SCRIPT : undefined);

export function sttEngine(): SttEngine | null {
	if (sttScript()) return "elevenlabs";
	if (keyValue("ELEVENLABS_API_KEY")) return "elevenlabs";
	if (keyValue("GROQ_API_KEY")) return "groq";
	if (keyValue("DEEPGRAM_API_KEY")) return "deepgram";
	return null;
}
