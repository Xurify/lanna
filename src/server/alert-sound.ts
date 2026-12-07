import * as fs from "node:fs/promises";
import * as path from "node:path";
import { PATHS } from "../../config.ts";

/** Next buffers at most this much of a request (next.config.ts proxyClientMaxBodySize). */
export const ALERT_SOUND_MAX_BYTES = 10 * 1024 * 1024;

export interface AlertSound {
	name: string;
	mimeType: string;
	size: number;
}

export class AlertSoundError extends Error {}

/** Shared by every language profile: a reminder tone is not tied to a language. */
export function alertSoundDir(): string {
	return path.join(PATHS.base, "sounds");
}

const metaPath = () => path.join(alertSoundDir(), "alert.json");
const audioPath = () => path.join(alertSoundDir(), "alert.audio");

const ascii = (bytes: Uint8Array, start: number, text: string) =>
	bytes.length >= start + text.length && [...text].every((ch, i) => bytes[start + i] === ch.charCodeAt(0));

export function detectAudioFormat(bytes: Uint8Array): string | null {
	if (bytes.length < 4) return null;
	if (ascii(bytes, 0, "ID3")) return "audio/mpeg";
	if (ascii(bytes, 0, "RIFF") && ascii(bytes, 8, "WAVE")) return "audio/wav";
	if (ascii(bytes, 0, "OggS")) return "audio/ogg";
	if (ascii(bytes, 0, "fLaC")) return "audio/flac";
	if (ascii(bytes, 4, "ftyp")) return "audio/mp4";
	if (bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) return "audio/webm";
	// MPEG audio frame sync: 11 set bits. Layer bits 00 mark ADTS AAC, anything else is MP1/2/3.
	if (bytes[0] === 0xff && (bytes[1]! & 0xe0) === 0xe0) return (bytes[1]! & 0x06) === 0 ? "audio/aac" : "audio/mpeg";
	return null;
}

export async function saveAlertSound(bytes: Uint8Array, originalName: string): Promise<AlertSound> {
	if (bytes.byteLength === 0) throw new AlertSoundError("The file is empty.");
	if (bytes.byteLength > ALERT_SOUND_MAX_BYTES) throw new AlertSoundError("The audio file is larger than 10 MB.");
	const mimeType = detectAudioFormat(bytes);
	if (!mimeType)
		throw new AlertSoundError("That file is not a supported audio format (MP3, WAV, OGG, M4A, AAC, FLAC).");
	const sound: AlertSound = {
		name: path.basename(originalName).slice(0, 100) || "Custom sound",
		mimeType,
		size: bytes.byteLength,
	};
	await fs.mkdir(alertSoundDir(), { recursive: true });
	await fs.writeFile(audioPath(), bytes);
	await fs.writeFile(metaPath(), JSON.stringify(sound));
	return sound;
}

export async function readAlertSound(): Promise<AlertSound | null> {
	try {
		const parsed = JSON.parse(await fs.readFile(metaPath(), "utf8")) as Partial<AlertSound>;
		if (typeof parsed.name !== "string" || typeof parsed.mimeType !== "string" || typeof parsed.size !== "number")
			return null;
		return { name: parsed.name, mimeType: parsed.mimeType, size: parsed.size };
	} catch {
		return null;
	}
}

export async function readAlertSoundBytes(): Promise<{ sound: AlertSound; bytes: Buffer } | null> {
	const sound = await readAlertSound();
	if (!sound) return null;
	try {
		return { sound, bytes: await fs.readFile(audioPath()) };
	} catch {
		return null;
	}
}

/** Safari plays media only from a server that answers Range requests with 206 (RFC 9110 §14). */
export function alertSoundResponse(bytes: Uint8Array, mimeType: string, range: string | null): Response {
	const total = bytes.byteLength;
	const headers = { "Content-Type": mimeType, "Accept-Ranges": "bytes" };
	const match = range ? /^bytes=(\d*)-(\d*)$/i.exec(range.trim()) : null;
	if (match && (match[1] || match[2])) {
		const start = match[1] ? Number(match[1]) : Math.max(0, total - Number(match[2]));
		const end = match[1] && match[2] ? Math.min(total - 1, Number(match[2])) : total - 1;
		if (start > end || start >= total)
			return new Response(null, { status: 416, headers: { ...headers, "Content-Range": `bytes */${total}` } });
		return new Response(bytes.slice(start, end + 1), {
			status: 206,
			headers: {
				...headers,
				"Content-Length": String(end - start + 1),
				"Content-Range": `bytes ${start}-${end}/${total}`,
			},
		});
	}
	return new Response(bytes.slice(), { headers: { ...headers, "Content-Length": String(total) } });
}

export async function deleteAlertSound(): Promise<void> {
	await fs.rm(metaPath(), { force: true });
	await fs.rm(audioPath(), { force: true });
}
