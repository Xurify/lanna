/**
 * MODEL ERRORS: a failed model call names the provider and the model, says
 * what went wrong, and where in Settings to fix it.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, test } from "node:test";

process.env.LANNA_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "lanna-model-error-"));

const { describeModelError, rethrowModelError } = await import("../src/server/model-error.ts");

const HAIKU = "anthropic:claude-haiku-5-5";
const nameOf = () => "Claude Haiku 5.5";

describe("describeModelError", () => {
	test("a rejected key names the provider, the model and where to enter a new key", () => {
		const err = new Error(
			'401 {"type":"error","error":{"type":"authentication_error","message":"invalid x-api-key"},"request_id":"req_1"}',
		);
		assert.equal(
			describeModelError(err, HAIKU, nameOf),
			"Anthropic did not accept the API key, so Claude Haiku 5.5 could not run. Enter a working Anthropic key in Settings → API keys. (401 authentication_error: invalid x-api-key)",
		);
	});

	test("a status followed by a colon and an unwrapped body still reads as a sentence", () => {
		const shown = describeModelError('503: {"message":"The model is overloaded","code":503}', HAIKU, nameOf);
		assert.ok(shown.startsWith("Anthropic had a problem on its side running Claude Haiku 5.5."));
		assert.ok(shown.endsWith("(503: The model is overloaded)"));
	});

	test("a key out of credit says to add credit or pick another model", () => {
		const err = new Error(
			'400 {"type":"error","error":{"type":"invalid_request_error","message":"Your credit balance is too low to access the Anthropic API."}}',
		);
		const shown = describeModelError(err, HAIKU, nameOf);
		assert.ok(shown.startsWith("The Anthropic API key is out of credit, so Claude Haiku 5.5 could not run."));
		assert.ok(shown.includes("Settings → AI models"));
		assert.ok(
			shown.endsWith("(400 invalid_request_error: Your credit balance is too low to access the Anthropic API)"),
		);
	});

	test("a model the provider does not offer points to the model picker", () => {
		const err = new Error('404 {"type":"error","error":{"type":"not_found_error","message":"model: claude-x"}}');
		assert.equal(
			describeModelError(err, HAIKU, nameOf),
			"Anthropic does not offer Claude Haiku 5.5 to this key. Pick another model in Settings → AI models. (404 not_found_error: model: claude-x)",
		);
	});

	test("a network failure says the provider could not be reached", () => {
		assert.equal(
			describeModelError(new Error("fetch failed"), HAIKU, nameOf),
			"Could not reach Anthropic to run Claude Haiku 5.5. Check the internet connection and try again.",
		);
	});

	test("falls back to the model id when the catalog has no name", () => {
		const shown = describeModelError(new Error("429 rate limited"), HAIKU, () => undefined);
		assert.equal(
			shown,
			"Anthropic is limiting requests to claude-haiku-5-5 right now. Try again in a minute. (429: rate limited)",
		);
	});

	test("without a model it keeps the plain brief error", () => {
		assert.equal(
			describeModelError(new Error("No model is configured for the Cheap slot"), null, nameOf),
			"No model is configured for the Cheap slot",
		);
	});

	test("caps the message at 320 characters", () => {
		const err = new Error(`500 ${JSON.stringify({ error: { type: "api_error", message: "x".repeat(600) } })}`);
		assert.ok(describeModelError(err, HAIKU, nameOf).length <= 320);
	});
});

describe("rethrowModelError", () => {
	test("lets a stop through as it is", () => {
		const stop = new Error("stopped");
		stop.name = "AbortError";
		assert.throws(
			() => rethrowModelError(HAIKU)(stop),
			(thrown) => thrown === stop,
		);
	});

	test("rethrows any other failure described", () => {
		assert.throws(() => rethrowModelError(HAIKU)(new Error("fetch failed")), /Could not reach Anthropic to run/);
	});
});
