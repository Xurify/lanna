"use client";

import { createAudioContext } from "@/components/audio-unlock";

export type BeatAudioMode = "off" | "click" | "groove";

export class BeatPulse {
	private audioContext: AudioContext | null = null;
	private noiseBuffer: AudioBuffer | null = null;
	private mode: BeatAudioMode = "off";

	setMode(mode: BeatAudioMode): void {
		this.mode = mode;
	}

	play(beatInBar: 0 | 1 | 2 | 3, beatMs: number): void {
		if (this.mode === "off") return;
		this.trigger(this.mode, beatInBar, beatMs);
	}

	preview(mode: BeatAudioMode, beatMs: number): void {
		if (mode === "off") return;
		this.trigger(mode, 0, beatMs);
	}

	close(): void {
		if (!this.audioContext) return;
		const context = this.audioContext;
		this.audioContext = null;
		this.noiseBuffer = null;
		void context.close().catch(() => undefined);
	}

	private ensureContext(): AudioContext | null {
		if (!this.audioContext) this.audioContext = createAudioContext();
		const context = this.audioContext;
		if (!context) return null;
		if (context.state === "suspended") {
			void context.resume().catch(() => undefined);
		}
		return context;
	}

	private ensureNoiseBuffer(context: AudioContext): AudioBuffer {
		if (this.noiseBuffer && this.noiseBuffer.sampleRate === context.sampleRate) {
			return this.noiseBuffer;
		}
		const length = Math.floor(context.sampleRate * 0.2);
		const buffer = context.createBuffer(1, length, context.sampleRate);
		const channel = buffer.getChannelData(0);
		for (let index = 0; index < length; index += 1) {
			channel[index] = Math.random() * 2 - 1;
		}
		this.noiseBuffer = buffer;
		return buffer;
	}

	private trigger(mode: Exclude<BeatAudioMode, "off">, beatInBar: 0 | 1 | 2 | 3, beatMs: number): void {
		try {
			const context = this.ensureContext();
			if (!context) return;
			const now = context.currentTime;
			if (mode === "click") {
				this.scheduleClick(context, now, beatInBar);
			} else {
				this.scheduleGroove(context, now, beatInBar, beatMs);
			}
		} catch {
			// Web Audio may be blocked prior to a user gesture.
		}
	}

	private scheduleClick(context: AudioContext, atTime: number, beatInBar: 0 | 1 | 2 | 3): void {
		const oscillator = context.createOscillator();
		const gain = context.createGain();
		oscillator.type = beatInBar === 3 ? "sine" : "triangle";
		const frequency = beatInBar === 0 ? 520 : beatInBar === 3 ? 740 : 410;
		const peak = beatInBar === 0 ? 0.1 : beatInBar === 3 ? 0.08 : 0.055;
		oscillator.frequency.setValueAtTime(frequency, atTime);
		gain.gain.setValueAtTime(0.0001, atTime);
		gain.gain.exponentialRampToValueAtTime(peak, atTime + 0.006);
		gain.gain.exponentialRampToValueAtTime(0.0001, atTime + 0.065);
		oscillator.connect(gain);
		gain.connect(context.destination);
		oscillator.start(atTime);
		oscillator.stop(atTime + 0.07);
	}

	private scheduleGroove(context: AudioContext, atTime: number, beatInBar: 0 | 1 | 2 | 3, beatMs: number): void {
		const swingOffsetSec = Math.max(0.12, (beatMs * 0.54) / 1000);
		const offbeatTime = atTime + swingOffsetSec;

		if (beatInBar === 0) {
			this.scheduleKick(context, atTime, 1);
			this.scheduleHat(context, atTime, 0.9);
			this.scheduleHat(context, offbeatTime, 0.52);
		} else if (beatInBar === 1) {
			this.scheduleRim(context, atTime, 0.95);
			this.scheduleHat(context, atTime, 0.68);
			this.scheduleHat(context, offbeatTime, 0.48);
		} else if (beatInBar === 2) {
			this.scheduleKick(context, atTime, 0.84);
			this.scheduleHat(context, atTime, 0.82);
			this.scheduleKick(context, offbeatTime, 0.45);
			this.scheduleHat(context, offbeatTime, 0.52);
		} else {
			this.scheduleRim(context, atTime, 1.05);
			this.scheduleHat(context, atTime, 0.78);
			this.scheduleWarmLanding(context, atTime);
			this.scheduleHat(context, offbeatTime, 0.48);
		}
	}

	private scheduleKick(context: AudioContext, atTime: number, strength: number): void {
		const oscillator = context.createOscillator();
		const filter = context.createBiquadFilter();
		const gain = context.createGain();
		oscillator.type = "sine";
		oscillator.frequency.setValueAtTime(124, atTime);
		oscillator.frequency.exponentialRampToValueAtTime(44, atTime + 0.095);
		filter.type = "lowpass";
		filter.frequency.setValueAtTime(240, atTime);
		gain.gain.setValueAtTime(0.0001, atTime);
		gain.gain.exponentialRampToValueAtTime(0.24 * strength, atTime + 0.005);
		gain.gain.exponentialRampToValueAtTime(0.0001, atTime + 0.19);
		oscillator.connect(filter);
		filter.connect(gain);
		gain.connect(context.destination);
		oscillator.start(atTime);
		oscillator.stop(atTime + 0.2);
	}

	private scheduleRim(context: AudioContext, atTime: number, strength: number): void {
		const bodyOscillator = context.createOscillator();
		const bodyGain = context.createGain();
		bodyOscillator.type = "triangle";
		bodyOscillator.frequency.setValueAtTime(215, atTime);
		bodyOscillator.frequency.exponentialRampToValueAtTime(150, atTime + 0.045);
		bodyGain.gain.setValueAtTime(0.0001, atTime);
		bodyGain.gain.exponentialRampToValueAtTime(0.075 * strength, atTime + 0.004);
		bodyGain.gain.exponentialRampToValueAtTime(0.0001, atTime + 0.065);
		bodyOscillator.connect(bodyGain);
		bodyGain.connect(context.destination);
		bodyOscillator.start(atTime);
		bodyOscillator.stop(atTime + 0.07);

		const noiseSource = context.createBufferSource();
		noiseSource.buffer = this.ensureNoiseBuffer(context);
		const filter = context.createBiquadFilter();
		filter.type = "bandpass";
		filter.frequency.setValueAtTime(1750, atTime);
		filter.Q.setValueAtTime(1.3, atTime);
		const noiseGain = context.createGain();
		noiseGain.gain.setValueAtTime(0.0001, atTime);
		noiseGain.gain.exponentialRampToValueAtTime(0.068 * strength, atTime + 0.004);
		noiseGain.gain.exponentialRampToValueAtTime(0.0001, atTime + 0.08);
		noiseSource.connect(filter);
		filter.connect(noiseGain);
		noiseGain.connect(context.destination);
		noiseSource.start(atTime);
		noiseSource.stop(atTime + 0.085);
	}

	private scheduleHat(context: AudioContext, atTime: number, strength: number): void {
		const noiseSource = context.createBufferSource();
		noiseSource.buffer = this.ensureNoiseBuffer(context);
		const filter = context.createBiquadFilter();
		filter.type = "highpass";
		filter.frequency.setValueAtTime(6800, atTime);
		const gain = context.createGain();
		gain.gain.setValueAtTime(0.0001, atTime);
		gain.gain.exponentialRampToValueAtTime(0.03 * strength, atTime + 0.003);
		gain.gain.exponentialRampToValueAtTime(0.0001, atTime + 0.03);
		noiseSource.connect(filter);
		filter.connect(gain);
		gain.connect(context.destination);
		noiseSource.start(atTime);
		noiseSource.stop(atTime + 0.035);
	}

	private scheduleWarmLanding(context: AudioContext, atTime: number): void {
		const filter = context.createBiquadFilter();
		filter.type = "lowpass";
		filter.frequency.setValueAtTime(560, atTime);
		filter.connect(context.destination);

		for (const frequency of [220, 329.63]) {
			const oscillator = context.createOscillator();
			const gain = context.createGain();
			oscillator.type = "sine";
			oscillator.frequency.setValueAtTime(frequency, atTime);
			gain.gain.setValueAtTime(0.0001, atTime);
			gain.gain.exponentialRampToValueAtTime(0.022, atTime + 0.012);
			gain.gain.exponentialRampToValueAtTime(0.0001, atTime + 0.18);
			oscillator.connect(gain);
			gain.connect(filter);
			oscillator.start(atTime);
			oscillator.stop(atTime + 0.19);
		}
	}
}
