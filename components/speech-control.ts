"use client";

type StopHandler = () => void;

const stoppers = new Map<StopHandler, (() => boolean) | undefined>();

export function registerSpeechStopper(stopper: StopHandler, keepOnNavigation?: () => boolean): () => void {
	stoppers.set(stopper, keepOnNavigation);
	return () => {
		stoppers.delete(stopper);
	};
}

export function stopPageSpeech(): void {
	for (const keep of stoppers.values()) if (keep?.()) return;
	stopSpeaking();
}

export function stopSpeaking(): void {
	for (const stopper of stoppers.keys()) stopper();
	if (
		typeof window !== "undefined" &&
		"speechSynthesis" in window &&
		(window.speechSynthesis.speaking || window.speechSynthesis.pending)
	) {
		window.speechSynthesis.cancel();
	}
}
