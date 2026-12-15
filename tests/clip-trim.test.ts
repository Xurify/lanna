/**
 * Trimming a custom reminder sound before it is saved: the edges stay inside the file and the length
 * limits, and the saved clip is a valid mono WAV of exactly the chosen part.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	CLIP_MAX_SECONDS,
	CLIP_MIN_SECONDS,
	defaultClip,
	encodeClipWav,
	formatClipTime,
	moveClipEdge,
	nearestEdge,
	waveformPeaks,
} from "../src/core/clip-trim.ts";
import { detectAudioFormat } from "../src/server/alert-sound.ts";

describe("clip trimming", () => {
	it("starts on the whole file, or its first 30 seconds", () => {
		assert.deepEqual(defaultClip(4.5), { start: 0, end: 4.5 });
		assert.deepEqual(defaultClip(200), { start: 0, end: CLIP_MAX_SECONDS });
	});

	it("keeps each edge inside the file and the clip between the shortest and longest length", () => {
		const range = { start: 10, end: 20 };
		assert.deepEqual(moveClipEdge(range, "start", -5, 120), { start: 0, end: 20 });
		assert.deepEqual(moveClipEdge(range, "start", 25, 120), { start: 20 - CLIP_MIN_SECONDS, end: 20 });
		assert.deepEqual(moveClipEdge(range, "end", 500, 120), { start: 90, end: 120 });
		assert.deepEqual(moveClipEdge(range, "end", 2, 120), { start: 10, end: 10 + CLIP_MIN_SECONDS });
		assert.deepEqual(moveClipEdge({ start: 50, end: 60 }, "start", 0, 120), { start: 0, end: 30 });
	});

	it("drags whichever edge is closer", () => {
		assert.equal(nearestEdge({ start: 2, end: 8 }, 4), "start");
		assert.equal(nearestEdge({ start: 2, end: 8 }, 6), "end");
	});

	it("scales the waveform so the loudest bar is full height", () => {
		const left = new Float32Array([0, 0.125, 0, 0.5]);
		const right = new Float32Array([0, -0.25, 0, 0]);
		assert.deepEqual(waveformPeaks([left, right], 2), [0.5, 1]);
		assert.deepEqual(waveformPeaks([new Float32Array(4)], 2), [0, 0]);
	});

	it("writes a mono 16-bit WAV of only the chosen part, faded at the cuts", () => {
		const rate = 8000;
		const left = new Float32Array(rate * 3).fill(0.5);
		const right = new Float32Array(rate * 3).fill(0.25);
		const wav = encodeClipWav([left, right], rate, { start: 1, end: 2 });
		const view = new DataView(wav.buffer);
		assert.equal(detectAudioFormat(wav), "audio/wav");
		assert.equal(view.getUint16(22, true), 1);
		assert.equal(view.getUint32(24, true), rate);
		assert.equal(view.getUint32(40, true), rate * 2);
		assert.equal(wav.length, 44 + rate * 2);
		assert.equal(view.getInt16(44, true), 0);
		assert.equal(view.getInt16(44 + (rate / 2) * 2, true), Math.round(0.375 * 0x7fff));
		assert.equal(view.getInt16(44 + (rate - 1) * 2, true), 0);
	});

	it("shows times as minutes, seconds and tenths", () => {
		assert.equal(formatClipTime(0), "0:00.0");
		assert.equal(formatClipTime(7.26), "0:07.3");
		assert.equal(formatClipTime(75.04), "1:15.0");
		assert.equal(formatClipTime(59.96), "1:00.0");
	});
});
