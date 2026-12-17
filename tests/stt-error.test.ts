/**
 * SPEECH-TO-TEXT ERRORS: a failed transcription says which service refused,
 * why, and where in Settings to fix it, never a raw JSON body.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, test } from "node:test";

process.env.LANNA_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "lanna-stt-error-"));

const { describeSttFailure } = await import("../src/server/stt-error.ts");

describe("describeSttFailure", () => {
	test("a rejected ElevenLabs key points to Settings and drops the JSON", () => {
		const body = JSON.stringify({
			detail: { type: "authentication_error", code: "unauthorized", message: "Invalid API key" },
		});
		const text = describeSttFailure("ElevenLabs", 401, body);
		assert.equal(
			text,
			"ElevenLabs did not accept the API key, so your speech was not transcribed. Enter a working ElevenLabs key in Settings → API keys, or switch engine in Settings → Sound. (401 unauthorized: Invalid API key)",
		);
		assert.doesNotMatch(text, /[{}"]/);
	});

	test("an exhausted quota reads as out of credit", () => {
		const body = JSON.stringify({ detail: { status: "quota_exceeded", message: "This request exceeds your quota." } });
		assert.match(describeSttFailure("ElevenLabs", 401, body), /^The ElevenLabs key is out of credit/);
	});

	test("Deepgram and Groq bodies are read too", () => {
		assert.match(
			describeSttFailure(
				"Deepgram",
				401,
				JSON.stringify({ err_code: "INVALID_AUTH", err_msg: "Invalid credentials." }),
			),
			/\(401 INVALID_AUTH: Invalid credentials\)$/,
		);
		assert.match(
			describeSttFailure("Groq", 429, JSON.stringify({ error: { code: "rate_limit_exceeded", message: "Slow down" } })),
			/^Groq is limiting speech-to-text requests/,
		);
	});

	test("a plain-text body and a server error still read cleanly", () => {
		assert.equal(
			describeSttFailure("Groq", 503, "Service Unavailable"),
			"Groq had a problem on its side transcribing your speech. Try again in a few minutes, or switch engine in Settings → Sound. (503: Service Unavailable)",
		);
	});
});
