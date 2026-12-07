/**
 * Notification Audio Engine.
 *
 * Provides:
 * 1. WebAudio synthesized presets (chime, bell, harp, gentle, subtle).
 * 2. A custom sound the learner uploads, kept in data/sounds/ by /api/alert-sound.
 * 3. Shares the lesson sound switch and master volume (lanna-sound, lanna-volume).
 */

import type { NotificationSoundPreset } from "@/src/core";
import { soundOn, volume as appVolume } from "@/components/lesson/sound";
import { adoptFormerStorage } from "@/components/former-storage";

const CUSTOM_SOUND_KEY = "lanna:custom-reminder-sound-data";
const CUSTOM_SOUND_NAME_KEY = "lanna:custom-reminder-sound-name";

let audioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
	if (typeof window === "undefined") return null;
	const Context =
		window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
	if (!Context) return null;
	if (!audioCtx || audioCtx.state === "closed") {
		audioCtx = new Context();
	}
	if (audioCtx.state === "suspended") {
		audioCtx.resume().catch(() => {});
	}
	return audioCtx;
}

export const CUSTOM_SOUND_URL = "/api/alert-sound";
const CUSTOM_SOUND_MAX_BYTES = 10 * 1024 * 1024;

export type CustomSoundInfo = { name: string | null; hasData: boolean };

async function uploadCustomSound(file: Blob, name: string): Promise<{ name: string; size: number }> {
	if (file.size > CUSTOM_SOUND_MAX_BYTES) throw new Error("The audio file is larger than 10 MB.");
	const form = new FormData();
	form.append("file", file, name);
	const res = await fetch(CUSTOM_SOUND_URL, { method: "POST", body: form });
	const body = (await res.json().catch(() => null)) as {
		sound?: { name: string; size: number };
		message?: string;
	} | null;
	if (!res.ok || !body?.sound) throw new Error(body?.message ?? "Could not save the audio file.");
	return body.sound;
}

let localSoundMove: Promise<void> | null = null;

/** Sounds uploaded before they lived in data/ sit in this browser's localStorage as a data URL. */
export function moveLocalSoundToDataFolder(): Promise<void> {
	if (typeof window === "undefined") return Promise.resolve();
	localSoundMove ??= (async () => {
		try {
			adoptFormerStorage(localStorage);
			const dataUrl = localStorage.getItem(CUSTOM_SOUND_KEY);
			if (!dataUrl) return;
			const name = localStorage.getItem(CUSTOM_SOUND_NAME_KEY) || "Custom sound";
			await uploadCustomSound(await (await fetch(dataUrl)).blob(), name);
			localStorage.removeItem(CUSTOM_SOUND_KEY);
			localStorage.removeItem(CUSTOM_SOUND_NAME_KEY);
		} catch {
			localSoundMove = null;
		}
	})();
	return localSoundMove;
}

export async function saveCustomSound(file: File): Promise<{ name: string; size: number }> {
	return uploadCustomSound(file, file.name);
}

export async function getCustomSoundInfo(): Promise<CustomSoundInfo> {
	await moveLocalSoundToDataFolder();
	try {
		const res = await fetch(`${CUSTOM_SOUND_URL}?info`);
		const body = (await res.json()) as { sound: { name: string } | null };
		return { name: body.sound?.name ?? null, hasData: Boolean(body.sound) };
	} catch {
		return { name: null, hasData: false };
	}
}

export async function deleteCustomSound(): Promise<void> {
	await fetch(CUSTOM_SOUND_URL, { method: "DELETE" });
}

/**
 * Plays a WebAudio note with smooth attack and exponential release.
 */
function playSynthNote(
	ctx: AudioContext,
	freq: number,
	startTime: number,
	duration: number,
	gainLevel: number,
	type: OscillatorType = "sine",
) {
	const osc = ctx.createOscillator();
	const gain = ctx.createGain();

	osc.type = type;
	osc.frequency.setValueAtTime(freq, startTime);

	gain.gain.setValueAtTime(0.0001, startTime);
	gain.gain.linearRampToValueAtTime(gainLevel, startTime + 0.02);
	gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

	osc.connect(gain);
	gain.connect(ctx.destination);

	osc.start(startTime);
	osc.stop(startTime + duration);
}

/**
 * Plays the chosen reminder sound preset or custom uploaded audio.
 */
export async function playReminderSound(preset: NotificationSoundPreset): Promise<void> {
	if (!soundOn() || preset === "none") return;

	const level = appVolume();
	if (level <= 0.001) return;

	// 1. Custom uploaded sound
	if (preset === "custom") {
		try {
			await moveLocalSoundToDataFolder();
			const audio = new Audio(CUSTOM_SOUND_URL);
			audio.volume = level;
			await audio.play();
			return;
		} catch {
			// Fallback to chime if custom playback fails
		}
	}

	// 2. Synthesized presets via Web Audio API
	const ctx = getAudioContext();
	if (!ctx) return;

	const now = ctx.currentTime;
	const masterGain = level * 0.4;

	switch (preset) {
		case "chime": {
			// Ascending melodic triad: C5 (523.25Hz), E5 (659.25Hz), G5 (783.99Hz)
			playSynthNote(ctx, 523.25, now, 0.45, masterGain * 0.7, "triangle");
			playSynthNote(ctx, 659.25, now + 0.12, 0.45, masterGain * 0.8, "triangle");
			playSynthNote(ctx, 783.99, now + 0.24, 0.75, masterGain * 0.9, "sine");
			break;
		}

		case "bell": {
			// Resonant desk bell: A5 (880Hz) + harmonics with long ringing decay
			playSynthNote(ctx, 880, now, 1.2, masterGain, "sine");
			playSynthNote(ctx, 1760, now, 0.8, masterGain * 0.4, "sine");
			playSynthNote(ctx, 2640, now, 0.5, masterGain * 0.2, "sine");
			break;
		}

		case "harp": {
			// Arpeggiated harp sequence: C5, G5, C6, E6
			playSynthNote(ctx, 523.25, now, 0.5, masterGain * 0.6, "triangle");
			playSynthNote(ctx, 783.99, now + 0.08, 0.5, masterGain * 0.7, "triangle");
			playSynthNote(ctx, 1046.5, now + 0.16, 0.6, masterGain * 0.8, "sine");
			playSynthNote(ctx, 1318.51, now + 0.24, 0.8, masterGain * 0.7, "sine");
			break;
		}

		case "gentle": {
			// Warm soft double chime (marimba style)
			playSynthNote(ctx, 440, now, 0.4, masterGain * 0.7, "sine");
			playSynthNote(ctx, 554.37, now + 0.15, 0.6, masterGain * 0.8, "sine");
			break;
		}

		case "subtle": {
			// Quiet dual click blip
			playSynthNote(ctx, 900, now, 0.08, masterGain * 0.5, "sine");
			playSynthNote(ctx, 1200, now + 0.07, 0.1, masterGain * 0.5, "sine");
			break;
		}

		default: {
			// Default to chime
			playSynthNote(ctx, 523.25, now, 0.45, masterGain * 0.7, "triangle");
			playSynthNote(ctx, 659.25, now + 0.12, 0.45, masterGain * 0.8, "triangle");
			playSynthNote(ctx, 783.99, now + 0.24, 0.75, masterGain * 0.9, "sine");
			break;
		}
	}
}
