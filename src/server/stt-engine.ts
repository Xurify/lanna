import { keyValue } from "./keys.ts";

export type SttEngine = "elevenlabs" | "deepgram" | "groq";

export const STT_ENGINES: readonly SttEngine[] = ["elevenlabs", "deepgram", "groq"];

export const sttScript = () => (process.env.NODE_ENV !== "production" ? process.env.LANNA_STT_SCRIPT : undefined);

export function availableSttEngines(): SttEngine[] {
	if (sttScript()) return ["elevenlabs"];
	const available: SttEngine[] = [];
	if (keyValue("ELEVENLABS_API_KEY")) available.push("elevenlabs");
	if (keyValue("DEEPGRAM_API_KEY")) available.push("deepgram");
	if (keyValue("GROQ_API_KEY")) available.push("groq");
	return available;
}

export function sttEngine(preferred?: SttEngine | "auto"): SttEngine | null {
	if (sttScript()) return "elevenlabs";
	if (preferred && preferred !== "auto") {
		if (preferred === "elevenlabs" && keyValue("ELEVENLABS_API_KEY")) return "elevenlabs";
		if (preferred === "deepgram" && keyValue("DEEPGRAM_API_KEY")) return "deepgram";
		if (preferred === "groq" && keyValue("GROQ_API_KEY")) return "groq";
		return null;
	}
	if (keyValue("ELEVENLABS_API_KEY")) return "elevenlabs";
	if (keyValue("GROQ_API_KEY")) return "groq";
	if (keyValue("DEEPGRAM_API_KEY")) return "deepgram";
	return null;
}
