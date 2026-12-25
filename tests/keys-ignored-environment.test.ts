import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { after, it } from "node:test";

const folder = fs.mkdtempSync(path.join(os.tmpdir(), "lanna-ignored-environment-"));
process.env.LANNA_AUTH_FILE = path.join(folder, "auth.json");
process.env.LANNA_IGNORE_ENV_KEYS = "1";
process.env.OPENROUTER_API_KEY = "openrouter-from-the-environment";
process.env.OPENAI_API_KEY = "openai-from-the-environment";
fs.writeFileSync(process.env.LANNA_AUTH_FILE, JSON.stringify({ OPENAI_API_KEY: "openai-saved-in-the-file" }));

const { keyStatus, keyValue } = await import("../src/server/keys.ts");

after(() => fs.rmSync(folder, { recursive: true, force: true }));

it("LANNA_IGNORE_ENV_KEYS leaves only the saved keys, for the app and for pi-ai", () => {
	assert.equal(keyValue("OPENROUTER_API_KEY"), undefined);
	assert.equal(process.env.OPENROUTER_API_KEY, undefined);
	assert.equal(keyValue("OPENAI_API_KEY"), "openai-saved-in-the-file");
	assert.equal(process.env.OPENAI_API_KEY, "openai-saved-in-the-file");
	assert.equal(keyStatus("OPENAI_API_KEY").source, "file");
});
