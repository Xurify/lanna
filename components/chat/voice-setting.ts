"use client";

import { useSyncExternalStore } from "react";
import { setSoundOn } from "@/components/lesson/sound";
import { unlockSpeechAudio } from "@/components/speech";
import { resumeVoiceReply, stopVoiceReply } from "@/components/chat/voice-queue";

const KEY = "lanna-voice-mode";
const listeners = new Set<() => void>();

function readVoiceMode(): boolean {
	try {
		return localStorage.getItem(KEY) === "1";
	} catch {
		return false;
	}
}

export function setVoiceMode(on: boolean): void {
	try {
		localStorage.setItem(KEY, on ? "1" : "0");
	} catch {}
	if (on) {
		setSoundOn(true);
		unlockSpeechAudio();
	} else {
		stopVoiceReply();
		resumeVoiceReply();
	}
	for (const listener of listeners) listener();
}

export function useVoiceModeSetting(): boolean {
	return useSyncExternalStore(
		(listener) => {
			listeners.add(listener);
			return () => listeners.delete(listener);
		},
		readVoiceMode,
		() => false,
	);
}
