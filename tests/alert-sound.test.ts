/**
 * The custom reminder sound: kept in data/sounds/, shared by every profile,
 * refused when it is not audio or passes the upload limit.
 */
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";
import { describe, it } from "node:test";
import { PATHS } from "../config.ts";
import {
	ALERT_SOUND_MAX_BYTES,
	alertSoundDir,
	AlertSoundError,
	alertSoundResponse,
	deleteAlertSound,
	detectAudioFormat,
	readAlertSound,
	readAlertSoundBytes,
	saveAlertSound,
} from "../src/server/alert-sound.ts";

const bytes = (...parts: Array<string | number[]>) =>
	new Uint8Array(parts.flatMap((p) => (typeof p === "string" ? [...p].map((c) => c.charCodeAt(0)) : p)));

describe("detectAudioFormat", () => {
	it("names each supported format from its first bytes", () => {
		assert.equal(detectAudioFormat(bytes("ID3", [3, 0, 0, 0])), "audio/mpeg");
		assert.equal(detectAudioFormat(bytes([0xff, 0xfb, 0x90, 0x00])), "audio/mpeg");
		assert.equal(detectAudioFormat(bytes([0xff, 0xf1, 0x50, 0x80])), "audio/aac");
		assert.equal(detectAudioFormat(bytes("RIFF", [0, 0, 0, 0], "WAVE")), "audio/wav");
		assert.equal(detectAudioFormat(bytes("OggS", [0])), "audio/ogg");
		assert.equal(detectAudioFormat(bytes("fLaC", [0])), "audio/flac");
		assert.equal(detectAudioFormat(bytes([0, 0, 0, 0x20], "ftypM4A ")), "audio/mp4");
		assert.equal(detectAudioFormat(bytes([0x1a, 0x45, 0xdf, 0xa3])), "audio/webm");
	});

	it("refuses images and text", () => {
		assert.equal(detectAudioFormat(bytes([0x89, 0x50, 0x4e, 0x47])), null);
		assert.equal(detectAudioFormat(bytes("RIFF", [0, 0, 0, 0], "WEBP")), null);
		assert.equal(detectAudioFormat(bytes("hello")), null);
	});
});

describe("saveAlertSound", () => {
	it("keeps the file and its name under data/sounds, and deletes both", async () => {
		const mp3 = bytes("ID3", [3, 0, 0, 0, 0, 0, 0]);
		const saved = await saveAlertSound(mp3, "C:/music/wake up.mp3");
		assert.deepEqual(saved, { name: "wake up.mp3", mimeType: "audio/mpeg", size: mp3.byteLength });
		assert.equal(path.dirname(alertSoundDir()), PATHS.base);
		assert.deepEqual(await readAlertSound(), saved);
		assert.deepEqual(new Uint8Array((await readAlertSoundBytes())!.bytes), mp3);

		await deleteAlertSound();
		assert.equal(await readAlertSound(), null);
		assert.equal(await readAlertSoundBytes(), null);
		assert.equal(fs.existsSync(alertSoundDir()) ? fs.readdirSync(alertSoundDir()).length : 0, 0);
	});

	it("refuses a file that is not audio, empty, or over the limit", async () => {
		await assert.rejects(saveAlertSound(bytes("hello"), "notes.mp3"), AlertSoundError);
		await assert.rejects(saveAlertSound(new Uint8Array(0), "empty.mp3"), AlertSoundError);
		const huge = new Uint8Array(ALERT_SOUND_MAX_BYTES + 1);
		huge.set(bytes("ID3"));
		await assert.rejects(saveAlertSound(huge, "long.mp3"), /larger than 10 MB/);
		assert.equal(await readAlertSound(), null);
	});
});

describe("alertSoundResponse", () => {
	const audio = new Uint8Array([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
	const body = async (res: Response) => [...new Uint8Array(await res.arrayBuffer())];

	it("sends the whole file and says it takes ranges", async () => {
		const res = alertSoundResponse(audio, "audio/wav", null);
		assert.equal(res.status, 200);
		assert.equal(res.headers.get("accept-ranges"), "bytes");
		assert.equal(res.headers.get("content-length"), "10");
		assert.deepEqual(await body(res), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
	});

	it("answers open, closed and suffix ranges with 206", async () => {
		const open = alertSoundResponse(audio, "audio/wav", "bytes=7-");
		assert.equal(open.status, 206);
		assert.equal(open.headers.get("content-range"), "bytes 7-9/10");
		assert.deepEqual(await body(open), [7, 8, 9]);
		const closed = alertSoundResponse(audio, "audio/wav", "bytes=0-1");
		assert.equal(closed.headers.get("content-range"), "bytes 0-1/10");
		assert.deepEqual(await body(closed), [0, 1]);
		assert.deepEqual(await body(alertSoundResponse(audio, "audio/wav", "bytes=-3")), [7, 8, 9]);
	});

	it("refuses a range past the end with 416", () => {
		const res = alertSoundResponse(audio, "audio/wav", "bytes=10-");
		assert.equal(res.status, 416);
		assert.equal(res.headers.get("content-range"), "bytes */10");
	});
});
