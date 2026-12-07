/** A reminder or alarm tone loops, so a few seconds is all it needs. */
export const CLIP_MAX_SECONDS = 30;
export const CLIP_MIN_SECONDS = 0.2;
/** decodeAudioData holds the whole source as 32-bit float PCM, about 12x an MP3's size per channel. */
export const CLIP_SOURCE_MAX_BYTES = 40 * 1024 * 1024;
const EDGE_FADE_SECONDS = 0.005;

export interface ClipRange {
	start: number;
	end: number;
}

export type ClipEdge = "start" | "end";

export function defaultClip(duration: number): ClipRange {
	return { start: 0, end: Math.min(duration, CLIP_MAX_SECONDS) };
}

/** Moves one edge, keeping the clip inside the source and between the shortest and longest allowed length. */
export function moveClipEdge(range: ClipRange, edge: ClipEdge, to: number, duration: number): ClipRange {
	const minLength = Math.min(CLIP_MIN_SECONDS, duration);
	if (edge === "start") {
		const start = Math.min(Math.max(0, to), range.end - minLength);
		return { start, end: Math.min(range.end, start + CLIP_MAX_SECONDS) };
	}
	const end = Math.max(Math.min(duration, to), range.start + minLength);
	return { start: Math.max(range.start, end - CLIP_MAX_SECONDS), end };
}

export function nearestEdge(range: ClipRange, at: number): ClipEdge {
	return Math.abs(at - range.start) <= Math.abs(at - range.end) ? "start" : "end";
}

/** The loudest sample in each of `bars` equal slices, scaled so the loudest slice is 1. */
export function waveformPeaks(channels: readonly Float32Array[], bars: number): number[] {
	const length = channels[0]?.length ?? 0;
	if (!length || bars <= 0) return [];
	const peaks = Array.from({ length: bars }, (_, bar) => {
		const from = Math.floor((bar * length) / bars);
		const to = Math.max(from + 1, Math.floor(((bar + 1) * length) / bars));
		let peak = 0;
		for (const channel of channels) {
			for (let i = from; i < to && i < length; i++) {
				const v = Math.abs(channel[i]!);
				if (v > peak) peak = v;
			}
		}
		return peak;
	});
	const loudest = Math.max(...peaks);
	return loudest > 0 ? peaks.map((p) => p / loudest) : peaks;
}

/** 16-bit mono PCM WAV of the clip, channels averaged, with a short fade at each cut so it does not click. */
export function encodeClipWav(
	channels: readonly Float32Array[],
	sampleRate: number,
	range: ClipRange,
): Uint8Array<ArrayBuffer> {
	const length = channels[0]?.length ?? 0;
	const from = Math.max(0, Math.floor(range.start * sampleRate));
	const to = Math.min(length, Math.ceil(range.end * sampleRate));
	const frames = Math.max(0, to - from);
	const fade = Math.min(Math.floor(EDGE_FADE_SECONDS * sampleRate), Math.floor(frames / 2));
	const out = new Uint8Array(44 + frames * 2);
	const view = new DataView(out.buffer);
	const text = (at: number, s: string) => [...s].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
	text(0, "RIFF");
	view.setUint32(4, 36 + frames * 2, true);
	text(8, "WAVE");
	text(12, "fmt ");
	view.setUint32(16, 16, true);
	view.setUint16(20, 1, true);
	view.setUint16(22, 1, true);
	view.setUint32(24, sampleRate, true);
	view.setUint32(28, sampleRate * 2, true);
	view.setUint16(32, 2, true);
	view.setUint16(34, 16, true);
	text(36, "data");
	view.setUint32(40, frames * 2, true);
	for (let i = 0; i < frames; i++) {
		let sum = 0;
		for (const channel of channels) sum += channel[from + i]!;
		let v = sum / channels.length;
		if (fade > 0 && i < fade) v *= i / fade;
		if (fade > 0 && i >= frames - fade) v *= (frames - 1 - i) / fade;
		view.setInt16(44 + i * 2, Math.round(Math.max(-1, Math.min(1, v)) * 0x7fff), true);
	}
	return out;
}

export function formatClipTime(seconds: number): string {
	const tenths = Math.round(seconds * 10);
	const minutes = Math.floor(tenths / 600);
	const rest = (tenths % 600) / 10;
	return `${minutes}:${rest < 10 ? "0" : ""}${rest.toFixed(1)}`;
}
