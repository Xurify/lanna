"use client";

import { useSyncExternalStore } from "react";
import {
	VOICE_STT_ENGINE_STORAGE_KEY,
	VOICE_TTS_ENGINE_STORAGE_KEY,
	type VoiceMicLanguage,
	type VoiceSttEngine,
	type VoiceSttEngineChoice,
	type VoiceTtsEngineChoice,
} from "@/src/core";

function deviceChoice<Choice extends string>(key: string, others: readonly Choice[]) {
	const listeners = new Set<() => void>();
	const automatic = "auto" as Choice;
	const read = (): Choice => {
		// Reading storage throws when the browser blocks it.
		try {
			const kept = localStorage.getItem(key) as Choice;
			return others.includes(kept) ? kept : automatic;
		} catch {
			return automatic;
		}
	};
	const subscribe = (listener: () => void) => {
		listeners.add(listener);
		return () => listeners.delete(listener);
	};
	return {
		read,
		save: (choice: Choice) => {
			try {
				localStorage.setItem(key, choice);
			} catch {}
			for (const listener of listeners) listener();
		},
		use: () => useSyncExternalStore(subscribe, read, () => automatic),
	};
}

const sttEngine = deviceChoice<VoiceSttEngineChoice>(VOICE_STT_ENGINE_STORAGE_KEY, ["elevenlabs", "deepgram", "groq"]);
const ttsEngine = deviceChoice<VoiceTtsEngineChoice>(VOICE_TTS_ENGINE_STORAGE_KEY, ["elevenlabs", "edge"]);
const micLanguage = deviceChoice<VoiceMicLanguage>("lanna-voice-mic-lang", ["en", "target"]);

export const setVoiceSttEngine = sttEngine.save;
export const useVoiceSttEngine = sttEngine.use;
export const getVoiceTtsEngine = ttsEngine.read;
export const setVoiceTtsEngine = ttsEngine.save;
export const useVoiceTtsEngine = ttsEngine.use;
export const setVoiceMicLanguage = micLanguage.save;
export const useVoiceMicLanguage = micLanguage.use;

export function chosenSttEngine(): VoiceSttEngine | undefined {
	const engine = sttEngine.read();
	return engine === "auto" ? undefined : engine;
}
