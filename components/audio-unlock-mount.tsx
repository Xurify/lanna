"use client";

import { useEffect } from "react";
import { unlockSpeechAudio } from "@/components/speech";

// WebKit only unlocks media playback and WebAudio inside touchstart, click, or keydown.
const UNLOCK_EVENTS: ReadonlyArray<keyof DocumentEventMap> = ["touchstart", "click", "keydown"];

export function AudioUnlock() {
	useEffect(() => {
		const unlock = () => {
			unlockSpeechAudio();
		};
		for (const eventName of UNLOCK_EVENTS) {
			document.addEventListener(eventName, unlock, { capture: true, passive: true });
		}
		return () => {
			for (const eventName of UNLOCK_EVENTS) {
				document.removeEventListener(eventName, unlock, { capture: true });
			}
		};
	}, []);
	return null;
}
