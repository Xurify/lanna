"use client";

export class BeatPulse {
	private audioContext: AudioContext | null = null;
	private muted = true;

	setMuted(muted: boolean): void {
		this.muted = muted;
	}

	click(beatInBar: 0 | 1 | 2 | 3): void {
		if (this.muted || typeof window === "undefined" || typeof AudioContext === "undefined") return;
		try {
			const context = (this.audioContext ??= new AudioContext());
			if (context.state === "suspended") {
				void context.resume().catch(() => undefined);
			}
			const now = context.currentTime;
			const oscillator = context.createOscillator();
			const gain = context.createGain();
			oscillator.type = beatInBar === 3 ? "sine" : "triangle";
			const frequency = beatInBar === 0 ? 520 : beatInBar === 3 ? 740 : 410;
			const peak = beatInBar === 0 ? 0.1 : beatInBar === 3 ? 0.08 : 0.055;
			oscillator.frequency.setValueAtTime(frequency, now);
			gain.gain.setValueAtTime(0.0001, now);
			gain.gain.exponentialRampToValueAtTime(peak, now + 0.006);
			gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.065);
			oscillator.connect(gain);
			gain.connect(context.destination);
			oscillator.start(now);
			oscillator.stop(now + 0.07);
		} catch {
			// Web Audio may be blocked prior to a user gesture.
		}
	}

	close(): void {
		if (!this.audioContext) return;
		const context = this.audioContext;
		this.audioContext = null;
		void context.close().catch(() => undefined);
	}
}
