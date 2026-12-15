"use client";

type StopHandler = () => void;

const stoppers = new Set<StopHandler>();

export function registerSpeechStopper(stopper: StopHandler): () => void {
	stoppers.add(stopper);
	return () => {
		stoppers.delete(stopper);
	};
}

export function stopSpeaking(): void {
	for (const stopper of stoppers) stopper();
	if (
		typeof window !== "undefined" &&
		"speechSynthesis" in window &&
		(window.speechSynthesis.speaking || window.speechSynthesis.pending)
	) {
		window.speechSynthesis.cancel();
	}
}
