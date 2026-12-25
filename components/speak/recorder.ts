"use client";

// ElevenLabs, Deepgram and Azure pronunciation scoring accept 16 kHz mono PCM WAV.

import { createAudioContext } from "@/components/audio-unlock";
import { chosenSttEngine } from "@/components/chat/voice-setting";
import type { PronScore, VoiceSttEngine } from "@/src/core";

interface Recording {
	wav: Blob;
	ms: number;
	spokeAt: number | null;
}

interface RecorderOptions {
	onLevel?: (level: number) => void;
	silenceMs?: number;
	maxMs?: number;
	onAutoStop?: () => void;
}

const RATE = 16_000;

const FLOOR = 0.016;

const levelOf = (rms: number) => Math.min(1, Math.max(0, (20 * Math.log10(rms + 1e-6) + 50) / 40));

export function micSupported(): boolean {
	return (
		typeof window !== "undefined" &&
		typeof AudioContext !== "undefined" &&
		"audioWorklet" in AudioContext.prototype &&
		!!navigator.mediaDevices?.getUserMedia
	);
}

export class Recorder {
	private stream: MediaStream | null = null;
	private ctx: AudioContext | null = null;
	private source: MediaStreamAudioSourceNode | null = null;
	private node: AudioWorkletNode | null = null;
	private frames: Int16Array[] = [];
	private startedAt = 0;
	private spokeAt: number | null = null;
	private lastLoud = 0;
	private done: Promise<Recording> | null = null;
	private resolve: ((r: Recording) => void) | null = null;
	private stopped = false;
	private flushed: (() => void) | null = null;
	private opts: RecorderOptions = {};

	get running(): boolean {
		return this.node !== null && !this.stopped;
	}

	async start(opts: RecorderOptions = {}): Promise<void> {
		if (this.node || this.ctx) return;
		this.opts = opts;
		this.frames = [];
		this.spokeAt = null;
		this.stopped = false;
		this.done = new Promise<Recording>((resolve) => {
			this.resolve = resolve;
		});
		// WebKit requires AudioContext creation and resume inside the synchronous tap gesture,
		// before awaiting getUserMedia.
		const context = createAudioContext(RATE);
		if (!context) {
			this.teardown();
			throw new Error("Audio capture is not supported in this browser.");
		}
		this.ctx = context;
		if (context.state === "suspended") void context.resume().catch(() => {});
		try {
			const stream = await navigator.mediaDevices.getUserMedia({
				audio: { echoCancellation: true, noiseSuppression: true, channelCount: 1 },
			});
			if (this.stopped) {
				stream.getTracks().forEach((track) => track.stop());
				this.teardown();
				return;
			}
			this.stream = stream;
			await context.audioWorklet.addModule("/worklets/pcm-capture.js");
			if (this.stopped) {
				this.teardown();
				return;
			}
			if (context.state === "suspended") await context.resume();
			const source = context.createMediaStreamSource(stream);
			this.source = source;
			const node = new AudioWorkletNode(context, "pcm-capture");
			this.node = node;
			node.port.onmessage = (event: MessageEvent) =>
				this.onMessage(event.data as { type?: string; rms?: number; buffer?: ArrayBuffer });
			source.connect(node);
			// An AudioWorkletNode only runs while it is connected toward the destination.
			node.connect(context.destination);
			this.startedAt = Date.now();
			this.lastLoud = this.startedAt;
		} catch (error) {
			this.teardown();
			throw error;
		}
	}

	async stop(): Promise<Recording> {
		const done = this.done;
		if (!done) return { wav: encodeWav([]), ms: 0, spokeAt: null };
		if (this.stopped) return done;
		this.stopped = true;
		this.source?.disconnect();
		this.source = null;
		await this.flush();
		const rate = this.ctx?.sampleRate || RATE;
		const frames = this.frames;
		const samples = frames.reduce((n, f) => n + f.length, 0);
		const recording: Recording = {
			wav: encodeWav(frames, rate),
			ms: Math.round((samples / rate) * 1000),
			spokeAt: this.spokeAt,
		};
		this.teardown();
		this.done = null;
		this.resolve?.({ ...recording });
		this.resolve = null;
		return recording;
	}

	cancel(): void {
		if (!this.node && !this.ctx && !this.done) return;
		this.stopped = true;
		this.done = null;
		this.resolve = null;
		this.teardown();
	}

	private onMessage(m: { type?: string; rms?: number; buffer?: ArrayBuffer }): void {
		if (m.type === "audio" && m.buffer) {
			this.frames.push(new Int16Array(m.buffer));
			return;
		}
		if (m.type === "flushed") {
			this.flushed?.();
			return;
		}
		if (m.type !== "level") return;
		const rms = m.rms ?? 0;
		const now = Date.now();
		if (rms > FLOOR) {
			this.spokeAt ??= now - this.startedAt;
			this.lastLoud = now;
		}
		this.opts.onLevel?.(levelOf(rms));
		if (this.stopped) return;
		if (this.opts.silenceMs && this.spokeAt !== null && now - this.lastLoud > this.opts.silenceMs) this.autoStop();
		else if (this.opts.maxMs && now - this.startedAt > this.opts.maxMs) this.autoStop();
	}

	private autoStop(): void {
		const onAutoStop = this.opts.onAutoStop;
		void this.stop().catch(() => undefined);
		onAutoStop?.();
	}

	private flush(): Promise<void> {
		const node = this.node;
		if (!node) return Promise.resolve();
		return new Promise<void>((res) => {
			const timer = setTimeout(() => {
				this.flushed = null;
				res();
			}, 250);
			this.flushed = () => {
				clearTimeout(timer);
				this.flushed = null;
				res();
			};
			node.port.postMessage({ type: "flush" });
		});
	}

	private teardown(): void {
		this.stream?.getTracks().forEach((t) => t.stop());
		this.stream = null;
		this.source?.disconnect();
		this.source = null;
		if (this.node) {
			this.node.port.onmessage = null;
			this.node.disconnect();
			this.node = null;
		}
		void this.ctx?.close().catch(() => undefined);
		this.ctx = null;
		this.frames = [];
	}
}

export function encodeWav(frames: Int16Array[], rate = RATE): Blob {
	const length = frames.reduce((n, f) => n + f.length, 0);
	const out = new DataView(new ArrayBuffer(44 + length * 2));
	const str = (o: number, v: string) => {
		for (let i = 0; i < v.length; i++) out.setUint8(o + i, v.charCodeAt(i));
	};
	str(0, "RIFF");
	out.setUint32(4, 36 + length * 2, true);
	str(8, "WAVE");
	str(12, "fmt ");
	out.setUint32(16, 16, true);
	out.setUint16(20, 1, true);
	out.setUint16(22, 1, true);
	out.setUint32(24, rate, true);
	out.setUint32(28, rate * 2, true);
	out.setUint16(32, 2, true);
	out.setUint16(34, 16, true);
	str(36, "data");
	out.setUint32(40, length * 2, true);
	let at = 44;
	for (const f of frames) {
		for (let i = 0; i < f.length; i++) {
			out.setInt16(at, f[i]!, true);
			at += 2;
		}
	}
	return new Blob([out.buffer], { type: "audio/wav" });
}

export async function scoreClip(wav: Blob, reference: string, heard?: string): Promise<PronScore | null> {
	const form = new FormData();
	form.set("audio", wav, "line.wav");
	form.set("reference", reference);
	if (heard) form.set("heard", heard);
	const res = await fetch("/api/pronounce", { method: "POST", body: form });
	const data = (await res.json().catch(() => ({}))) as { score?: PronScore | null; message?: string };
	if (!res.ok) throw new Error(data.message ?? `HTTP ${res.status}`);
	return data.score ?? null;
}

interface TranscribeOptions {
	engine?: VoiceSttEngine;
	feature?: "dictation";
	signal?: AbortSignal;
}

export async function transcribeClip(
	wav: Blob,
	language?: string,
	{ engine = chosenSttEngine(), feature, signal }: TranscribeOptions = {},
): Promise<string> {
	const form = new FormData();
	form.set("audio", wav, "line.wav");
	for (const [name, value] of Object.entries({ lang: language, engine, feature })) if (value) form.set(name, value);
	const response = await fetch("/api/stt", { method: "POST", body: form, signal });
	const body = (await response.json().catch(() => ({}))) as { text?: string; message?: string };
	if (!response.ok) throw new Error(body.message ?? `HTTP ${response.status}`);
	return (body.text ?? "").trim();
}
