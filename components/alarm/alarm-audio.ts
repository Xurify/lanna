"use client";

import type { AlarmToneId } from "@/src/core";
import { adoptFormerStorage } from "@/components/former-storage";

const CUSTOM_SOUND_KEY = "lanna:custom-reminder-sound-data";
const RAMP_DURATION_MS = 30_000;

let sharedAudioContext: AudioContext | null = null;
let loopTimer: ReturnType<typeof setInterval> | null = null;
let customAudioElement: HTMLAudioElement | null = null;
let startedAtMs = 0;
let activeTone: AlarmToneId = "bright";
let activeRamp = true;
let activePlaying = false;

function ensureAudioContext(): AudioContext | null {
	if (typeof window === "undefined") return null;
	const AudioCtor =
		window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
	if (!AudioCtor) return null;
	if (!sharedAudioContext || sharedAudioContext.state === "closed") {
		sharedAudioContext = new AudioCtor();
	}
	return sharedAudioContext;
}

export async function unlockAlarmAudio(): Promise<boolean> {
	const context = ensureAudioContext();
	if (!context) return false;
	try {
		if (context.state === "suspended") {
			await context.resume();
		}
		// Playing a 1-sample silent buffer inside a gesture unlocks WebAudio for delayed timers on iOS Safari.
		const buffer = context.createBuffer(1, 1, 22050);
		const source = context.createBufferSource();
		source.buffer = buffer;
		source.connect(context.destination);
		source.start(0);
		return context.state === "running";
	} catch {
		return false;
	}
}

function rampFactor(gradualRamp: boolean): number {
	if (!gradualRamp) return 1;
	const elapsed = Math.max(0, Date.now() - startedAtMs);
	const progress = Math.min(1, elapsed / RAMP_DURATION_MS);
	return 0.22 + progress * 0.78;
}

function scheduleNote(
	context: AudioContext,
	frequency: number,
	offsetSeconds: number,
	durationSeconds: number,
	peakGain: number,
	waveform: OscillatorType,
): void {
	const start = context.currentTime + offsetSeconds;
	const oscillator = context.createOscillator();
	const gainNode = context.createGain();
	oscillator.type = waveform;
	oscillator.frequency.setValueAtTime(frequency, start);
	gainNode.gain.setValueAtTime(0.0001, start);
	gainNode.gain.linearRampToValueAtTime(peakGain, start + 0.015);
	gainNode.gain.exponentialRampToValueAtTime(0.0001, start + durationSeconds);
	oscillator.connect(gainNode);
	gainNode.connect(context.destination);
	oscillator.start(start);
	oscillator.stop(start + durationSeconds + 0.02);
}

function playAlarmPattern(context: AudioContext, tone: AlarmToneId, gainScale: number): void {
	const master = Math.min(0.65, Math.max(0.08, gainScale * 0.55));
	switch (tone) {
		case "bell": {
			scheduleNote(context, 987.77, 0, 0.55, master, "sine");
			scheduleNote(context, 1975.53, 0, 0.35, master * 0.45, "sine");
			scheduleNote(context, 987.77, 0.24, 0.55, master, "sine");
			scheduleNote(context, 1975.53, 0.24, 0.35, master * 0.45, "sine");
			scheduleNote(context, 1318.51, 0.62, 0.65, master * 0.9, "triangle");
			break;
		}
		case "pulse": {
			scheduleNote(context, 880, 0, 0.16, master * 0.95, "square");
			scheduleNote(context, 1174.66, 0.2, 0.16, master * 0.95, "square");
			scheduleNote(context, 880, 0.42, 0.16, master * 0.95, "square");
			scheduleNote(context, 1174.66, 0.62, 0.24, master, "square");
			break;
		}
		case "bright":
		case "custom":
		default: {
			scheduleNote(context, 523.25, 0, 0.32, master * 0.85, "triangle");
			scheduleNote(context, 659.25, 0.14, 0.32, master * 0.9, "triangle");
			scheduleNote(context, 783.99, 0.28, 0.38, master * 0.95, "triangle");
			scheduleNote(context, 1046.5, 0.44, 0.65, master, "sine");
			break;
		}
	}
}

function intervalForTone(tone: AlarmToneId): number {
	if (tone === "pulse") return 1400;
	if (tone === "bell") return 1800;
	return 2100;
}

function readCustomSoundUrl(): string | null {
	if (typeof window === "undefined") return null;
	try {
		adoptFormerStorage(localStorage);
		return localStorage.getItem(CUSTOM_SOUND_KEY);
	} catch {
		return null;
	}
}

export async function previewAlarmTone(tone: AlarmToneId): Promise<void> {
	await unlockAlarmAudio();
	if (tone === "custom") {
		const dataUrl = readCustomSoundUrl();
		if (dataUrl) {
			try {
				const audio = new Audio(dataUrl);
				audio.volume = 0.7;
				await audio.play();
				setTimeout(() => {
					audio.pause();
					audio.currentTime = 0;
				}, 2200);
				return;
			} catch {
				// Fall through to synthesized preview when custom audio fails.
			}
		}
	}
	const context = ensureAudioContext();
	if (!context) return;
	if (context.state === "suspended") {
		await context.resume().catch(() => {});
	}
	playAlarmPattern(context, tone, 0.65);
}

export function stopAlarmSound(): void {
	activePlaying = false;
	if (loopTimer !== null) {
		clearInterval(loopTimer);
		loopTimer = null;
	}
	if (customAudioElement) {
		try {
			customAudioElement.pause();
			customAudioElement.currentTime = 0;
		} catch {
			// Ignore already-disposed audio element.
		}
		customAudioElement = null;
	}
}

export async function startAlarmSound(
	tone: AlarmToneId,
	options: { gradualRamp?: boolean; resetRamp?: boolean } = {},
): Promise<{ playing: boolean }> {
	stopAlarmSound();
	activeTone = tone;
	activeRamp = options.gradualRamp ?? true;
	if (options.resetRamp !== false || startedAtMs === 0) {
		startedAtMs = Date.now();
	}
	activePlaying = true;

	if (tone === "custom") {
		const dataUrl = readCustomSoundUrl();
		if (dataUrl) {
			try {
				const audio = new Audio(dataUrl);
				audio.loop = true;
				audio.volume = rampFactor(activeRamp);
				customAudioElement = audio;
				await audio.play();
				if (activeRamp) {
					loopTimer = setInterval(() => {
						if (!activePlaying || !customAudioElement) return;
						customAudioElement.volume = rampFactor(true);
					}, 1000);
				}
				return { playing: true };
			} catch {
				customAudioElement = null;
			}
		}
	}

	const context = ensureAudioContext();
	if (!context) return { playing: false };
	if (context.state === "suspended") {
		await context.resume().catch(() => {});
	}
	if (context.state !== "running") {
		return { playing: false };
	}

	const playCycle = () => {
		if (!activePlaying) return;
		if (context.state === "suspended") {
			void context.resume().catch(() => {});
			return;
		}
		playAlarmPattern(context, activeTone, rampFactor(activeRamp));
	};

	playCycle();
	loopTimer = setInterval(playCycle, intervalForTone(activeTone));
	return { playing: true };
}
