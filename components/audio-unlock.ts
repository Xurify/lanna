"use client";

// Minimal valid 1-sample silent PCM WAV for unlocking WebKit HTMLAudioElement inside a user gesture.
export const SILENT_WAV_DATA_URI =
	"data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA";

type AudioContextConstructor = typeof AudioContext;

function audioContextConstructor(): AudioContextConstructor | null {
	if (typeof window === "undefined") return null;
	const host = window as unknown as {
		AudioContext?: AudioContextConstructor;
		webkitAudioContext?: AudioContextConstructor;
	};
	return host.AudioContext ?? host.webkitAudioContext ?? null;
}

export function createAudioContext(sampleRate?: number): AudioContext | null {
	const Constructor = audioContextConstructor();
	if (!Constructor) return null;
	if (sampleRate) {
		try {
			return new Constructor({ sampleRate });
		} catch {
			// Some mobile browsers reject custom sample rates on AudioContext.
		}
	}
	try {
		return new Constructor();
	} catch {
		return null;
	}
}

export function markAudioInline(audio: HTMLAudioElement): void {
	const element = audio as HTMLAudioElement & {
		playsInline?: boolean;
		setAttribute?: (name: string, value: string) => void;
	};
	element.playsInline = true;
	element.setAttribute?.("playsinline", "");
	element.setAttribute?.("webkit-playsinline", "");
}

export function primeAudioElement(audio: HTMLAudioElement): void {
	markAudioInline(audio);
	if (audio.src && audio.src !== SILENT_WAV_DATA_URI) return;
	audio.src = SILENT_WAV_DATA_URI;
	const attempt = audio.play();
	if (attempt && typeof attempt.then === "function") {
		void attempt
			.then(() => {
				if (audio.src === SILENT_WAV_DATA_URI) audio.pause();
			})
			.catch(() => {});
	}
}
