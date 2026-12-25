import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const SECRET = /KEY|TOKEN|SECRET|PASSWORD|CREDENTIAL/i;
const PROVIDER = /^(AWS|GOOGLE|GCLOUD|CLOUDSDK|AZURE|ANTHROPIC|OPENAI|OPENROUTER|GEMINI)_/;
const CHANGES_NODE = new Set(["NODE_OPTIONS", "NODE_PATH", "LANNA_DEV_URL", "ELECTRON_RUN_AS_NODE"]);

function environmentFor(home) {
	const inherited = Object.entries(process.env).filter(
		([name]) => !SECRET.test(name) && !PROVIDER.test(name) && !CHANGES_NODE.has(name),
	);
	return {
		...Object.fromEntries(inherited),
		HOME: home,
		USERPROFILE: home,
		APPDATA: path.join(home, "config"),
		LOCALAPPDATA: path.join(home, "local"),
		XDG_CONFIG_HOME: path.join(home, "config"),
		XDG_CACHE_HOME: path.join(home, "cache"),
		LANNA_DATA_DIR: path.join(home, "data"),
		LANNA_AUTH_FILE: path.join(home, "auth.json"),
		LANNA_IGNORE_ENV_KEYS: "1",
		NODE_ENV: "production",
		ELECTRON_RUN_AS_NODE: "1",
	};
}

/** @template Result @param {(place: { home: string, env: Record<string, string | undefined> }) => Promise<Result>} use */
export async function withCleanHome(use) {
	const home = fs.mkdtempSync(path.join(os.tmpdir(), "lanna-clean-home-"));
	try {
		return await use({ home, env: environmentFor(home) });
	} finally {
		// Windows keeps a just-ended process's files locked for a moment.
		fs.rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
	}
}
