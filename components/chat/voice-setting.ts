"use client";

import { useSyncExternalStore } from "react";
import {
	VOICE_STT_ENGINE_STORAGE_KEY,
	VOICE_TTS_ENGINE_STORAGE_KEY,
	type VoiceMicLanguage,
	type VoiceSttEngineChoice,
	type VoiceTtsEngineChoice,
} from "@/src/core";

const STT_KEY = VOICE_STT_ENGINE_STORAGE_KEY;
const TTS_KEY = VOICE_TTS_ENGINE_STORAGE_KEY;
const LANG_KEY = "lanna-voice-mic-lang";

const STT_CHOICES = new Set<VoiceSttEngineChoice>(["auto", "elevenlabs", "deepgram", "groq"]);
const TTS_CHOICES = new Set<VoiceTtsEngineChoice>(["auto", "elevenlabs", "edge"]);
const LANG_CHOICES = new Set<VoiceMicLanguage>(["auto", "en", "target"]);

function createPrefStore<T>(read: () => T, write: (value: T) => void, serverDefault: T) {
	const listeners = new Set<() => void>();
	const notify = () => {
		for (const listener of listeners) listener();
	};
	return {
		get: read,
		set: (value: T) => {
			write(value);
			notify();
		},
		use: (): T =>
			useSyncExternalStore(
				(listener) => {
					listeners.add(listener);
					return () => listeners.delete(listener);
				},
				read,
				() => serverDefault,
			),
	};
}

function readStorage(key: string): string | null {
	try {
		return localStorage.getItem(key);
	} catch {
		return null;
	}
}

function writeStorage(key: string, value: string): void {
	try {
		localStorage.setItem(key, value);
	} catch {}
}

const sttStore = createPrefStore<VoiceSttEngineChoice>(
	() => {
		const raw = readStorage(STT_KEY);
		return raw && STT_CHOICES.has(raw as VoiceSttEngineChoice) ? (raw as VoiceSttEngineChoice) : "auto";
	},
	(value) => writeStorage(STT_KEY, value),
	"auto",
);

const ttsStore = createPrefStore<VoiceTtsEngineChoice>(
	() => {
		const raw = readStorage(TTS_KEY);
		return raw && TTS_CHOICES.has(raw as VoiceTtsEngineChoice) ? (raw as VoiceTtsEngineChoice) : "auto";
	},
	(value) => writeStorage(TTS_KEY, value),
	"auto",
);

const micLangStore = createPrefStore<VoiceMicLanguage>(
	() => {
		const raw = readStorage(LANG_KEY);
		return raw && LANG_CHOICES.has(raw as VoiceMicLanguage) ? (raw as VoiceMicLanguage) : "auto";
	},
	(value) => writeStorage(LANG_KEY, value),
	"auto",
);

export const getVoiceSttEngine = sttStore.get;
export const setVoiceSttEngine = sttStore.set;
export const useVoiceSttEngine = sttStore.use;

export const getVoiceTtsEngine = ttsStore.get;
export const setVoiceTtsEngine = ttsStore.set;
export const useVoiceTtsEngine = ttsStore.use;

export const getVoiceMicLanguage = micLangStore.get;
export const setVoiceMicLanguage = micLangStore.set;
export const useVoiceMicLanguage = micLangStore.use;
