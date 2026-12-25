import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { after, describe, it } from "node:test";
import { findEnvKeys } from "../node_modules/@earendil-works/pi-ai/dist/env-api-keys.js";
import { builtinProviders } from "../node_modules/@earendil-works/pi-ai/dist/providers/all.js";
import { keyProblem, PROVIDER_KEYS, SERVICE_KEYS } from "../src/core/key-catalog.ts";

for (const { id } of SERVICE_KEYS) delete process.env[id];
for (const { envVar } of PROVIDER_KEYS) delete process.env[envVar];

const folder = fs.mkdtempSync(path.join(os.tmpdir(), "lanna-keys-"));
process.env.LANNA_AUTH_FILE = path.join(folder, "auth.json");
process.env.BRAVE_API_KEY = "brave-from-the-environment";
process.env.OPENROUTER_API_KEY = "openrouter-from-the-environment";
fs.writeFileSync(
	process.env.LANNA_AUTH_FILE,
	JSON.stringify({
		TAVILY_API_KEY: "tvly-saved-in-the-file",
		OPENROUTER_API_KEY: "openrouter-saved",
		OLD: "x",
		BAD: 7,
	}),
);

const {
	deleteKey,
	initAuthEnv,
	keyStatus,
	keyStatuses,
	keyValue,
	providerKeyPresent,
	redactSecrets,
	saveKey,
	setKeyEnabled,
} = await import("../src/server/keys.ts");
const { savedKeys } = await import("../src/store/auth.ts");

after(() => fs.rmSync(folder, { recursive: true, force: true }));

describe("the key catalog", () => {
	it("knows every provider pi-ai can use with one plain key", () => {
		const needMoreThanAKey = [
			"github-copilot",
			"amazon-bedrock",
			"google-vertex",
			"azure",
			"cloudflare-workers-ai",
			"cloudflare-ai-gateway",
		];
		const everyVariableSet = new Proxy({}, { get: () => "x", has: () => true });
		const expected = builtinProviders().flatMap(({ id, name }: { id: string; name: string }) => {
			const variable = findEnvKeys(id, everyVariableSet)?.[0];
			if (!variable || needMoreThanAKey.includes(id)) return [];
			return [`${id} ${id === "anthropic" ? "ANTHROPIC_API_KEY" : variable} ${name}`];
		});
		assert.deepEqual(
			PROVIDER_KEYS.map(({ id, envVar, label }) => `${id} ${envVar} ${label}`).toSorted(),
			expected.toSorted(),
		);
	});

	it("catches a key that was cut off or copied from somewhere else", () => {
		assert.equal(keyProblem("DEEPGRAM_API_KEY", ` ${"d".repeat(40)} `), null);
		assert.match(keyProblem("DEEPGRAM_API_KEY", "d".repeat(19))!, /at least 20 characters/);
		assert.match(keyProblem("DEEPL_API_KEY", "0f1e2d3c-4b5a-6978")!, /at least 30/);
		assert.match(keyProblem("TAVILY_API_KEY", "sk-or-v1-abcdefghijklmnop")!, /starts with "tvly-"/);
		assert.match(keyProblem("OPENAI_API_KEY", "has a space in it")!, /no spaces/);
		assert.equal(keyProblem("AZURE_SPEECH_REGION", "westeurope"), null);
		assert.match(keyProblem("AZURE_SPEECH_REGION", "West Europe")!, /westeurope/);
	});

	it("opens Cloudflare's token page with the backup permissions chosen", () => {
		const page = new URL(SERVICE_KEYS.find(({ id }) => id === "CLOUDFLARE_API_TOKEN")!.docsUrl);
		assert.match(page.searchParams.get("permissionGroupKeys")!, /workers_r2.*edit/);
	});
});

describe("keys in use", () => {
	it("the environment wins over the file, and the file fills the gaps", () => {
		assert.equal(keyValue("OPENROUTER_API_KEY"), "openrouter-from-the-environment");
		assert.equal(keyStatus("OPENROUTER_API_KEY").shadowedByEnv, true);
		assert.equal(process.env.TAVILY_API_KEY, "tvly-saved-in-the-file");
		assert.equal(keyStatus("TAVILY_API_KEY").source, "file");
		assert.equal(providerKeyPresent("openrouter"), true);
		assert.equal(providerKeyPresent("openai"), false);
	});

	it("a status never carries the key itself", () => {
		assert.equal(JSON.stringify(keyStatuses()).includes("openrouter-from"), false);
		assert.equal(keyStatus("TAVILY_API_KEY").masked, "…file (22 chars)");
	});

	it("lists the services, the providers with a key, and what else the file holds", () => {
		const ids = keyStatuses().map(({ id }) => id);
		for (const id of ["DEEPGRAM_API_KEY", "OPENROUTER_API_KEY", "OLD"]) assert.ok(ids.includes(id), id);
		for (const id of ["OPENAI_API_KEY", "BAD"]) assert.ok(!ids.includes(id), id);
	});

	it("a saved key works at once and goes away when deleted", () => {
		const saved = saveKey("OPENAI_API_KEY", "  sk-a-throwaway-key  ");
		assert.ok(saved.ok);
		assert.ok(saved.status.savedAt);
		assert.equal(process.env.OPENAI_API_KEY, "sk-a-throwaway-key");
		assert.equal(savedKeys.all().OPENAI_API_KEY, "sk-a-throwaway-key");
		assert.equal(deleteKey("OPENAI_API_KEY").present, false);
		assert.equal(process.env.OPENAI_API_KEY, undefined);
		assert.equal(savedKeys.all().OLD, "x");
	});

	it("refuses a broken key and a name it does not know, and writes nothing", () => {
		const before = savedKeys.all();
		assert.equal(saveKey("OPENAI_API_KEY", "short").ok, false);
		assert.equal(saveKey("PATH", "a-long-enough-value").ok, false);
		assert.deepEqual(savedKeys.all(), before);
	});

	it("a key that is switched off stays saved but nothing can use it, even after a restart", () => {
		for (const id of ["TAVILY_API_KEY", "BRAVE_API_KEY"]) {
			const value = keyValue(id);
			setKeyEnabled(id, false);
			initAuthEnv();
			assert.equal(keyValue(id), undefined);
			assert.equal(process.env[id], undefined);
			assert.deepEqual([keyStatus(id).present, keyStatus(id).disabled], [true, true]);
			setKeyEnabled(id, true);
			assert.equal(keyValue(id), value);
			assert.equal(process.env[id], value);
		}
	});

	it("saving a new key switches it back on", () => {
		setKeyEnabled("TAVILY_API_KEY", false);
		saveKey("TAVILY_API_KEY", "tvly-a-replacement-key");
		assert.equal(keyValue("TAVILY_API_KEY"), "tvly-a-replacement-key");
	});

	it("hides keys in a text but not the plain region", () => {
		saveKey("AZURE_SPEECH_REGION", "westeurope");
		assert.equal(redactSecrets("westeurope tvly-a-replacement-key"), "westeurope [key hidden]");
	});
});
