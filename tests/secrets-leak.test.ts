import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { after, describe, it } from "node:test";
import { pathToFileURL } from "node:url";

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "lanna-secrets-"));
process.env.LANNA_DATA_DIR = path.join(TMP, "data");
process.env.LANNA_AUTH_FILE = path.join(TMP, "auth.json");
process.env.LANNA_IGNORE_ENV_KEYS = "1";
delete process.env.LANNA_DESKTOP_SERVER;
delete process.env.LANNA_DESKTOP_API_SECRET;

const canary = (name: string) => `canary-${name}-7f3a9c2e51b84d60a1c3e5f70912ab34-wxyz`;
const SECRETS: Record<string, string> = {
	OPENROUTER_API_KEY: canary("openrouter"),
	ELEVENLABS_API_KEY: canary("elevenlabs"),
	DEEPGRAM_API_KEY: canary("deepgram"),
	AZURE_SPEECH_KEY: canary("azure"),
	GROQ_API_KEY: canary("groq"),
	ANTHROPIC_API_KEY: canary("anthropic"),
	TAVILY_API_KEY: canary("tavily"),
	SOME_UNKNOWN_VAR: canary("unknown"),
};
const CREDENTIAL_TOKENS = [
	canary("chatgpt-access"),
	canary("chatgpt-refresh"),
	canary("chatgpt-id"),
	canary("copilot-access"),
	canary("copilot-refresh"),
	canary("xai-access"),
];

const PROXY_SECRET_CANARY = canary("proxy-secret");
const YOUTUBE_PROXY_PASSWORD_CANARY = canary("yt-proxy-pass");
const YOUTUBE_PROXY_CANARY = `socks5h://relay:${YOUTUBE_PROXY_PASSWORD_CANARY}@nas.tail1234.ts.net:1080`;
const LOGIN_SALT_CANARY = "0123456789abcdef0123456789abcdef";
const LOGIN_HASH_CANARY = "fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210";

process.env.LANNA_PROXY_SECRET = PROXY_SECRET_CANARY;
process.env.LANNA_YOUTUBE_PROXY = YOUTUBE_PROXY_CANARY;

fs.mkdirSync(process.env.LANNA_DATA_DIR, { recursive: true });
fs.writeFileSync(process.env.LANNA_AUTH_FILE, JSON.stringify(SECRETS), { mode: 0o600 });
fs.writeFileSync(
	path.join(process.env.LANNA_DATA_DIR, "web-login.json"),
	JSON.stringify({
		version: 1,
		password: {
			version: 1,
			algo: "scrypt",
			N: 1024,
			r: 8,
			p: 1,
			keyLength: 32,
			salt: LOGIN_SALT_CANARY,
			hash: LOGIN_HASH_CANARY,
			changedAt: "2026-12-25T00:00:00Z",
		},
		throttle: { addresses: {}, globalAttempts: [], globalLockedUntil: 0 },
	}),
	{ mode: 0o600 },
);
fs.writeFileSync(
	path.join(TMP, "subscriptions.json"),
	JSON.stringify({
		version: 1,
		deviceId: "00000000-0000-4000-8000-000000000000",
		credentials: {
			chatgpt: {
				type: "oauth",
				access: CREDENTIAL_TOKENS[0],
				refresh: CREDENTIAL_TOKENS[1],
				idToken: CREDENTIAL_TOKENS[2],
				expires: Date.now() + 3_600_000,
			},
			"github-copilot-subscription": {
				type: "oauth",
				access: CREDENTIAL_TOKENS[3],
				refresh: CREDENTIAL_TOKENS[4],
				expires: Date.now() + 3_600_000,
			},
			"xai-subscription": {
				type: "oauth",
				access: CREDENTIAL_TOKENS[5],
				refresh: "r",
				expires: Date.now() + 3_600_000,
			},
		},
	}),
	{ mode: 0o600 },
);

const { initAuthEnv, redactSecrets } = await import("../src/server/keys.ts");
initAuthEnv();

const originalFetch = globalThis.fetch;
after(() => {
	globalThis.fetch = originalFetch;
	delete process.env.LANNA_PROXY_SECRET;
	delete process.env.LANNA_YOUTUBE_PROXY;
	fs.rmSync(TMP, { recursive: true, force: true });
});

const everySecret = [
	...Object.values(SECRETS),
	...CREDENTIAL_TOKENS,
	PROXY_SECRET_CANARY,
	YOUTUBE_PROXY_PASSWORD_CANARY,
	YOUTUBE_PROXY_CANARY,
	LOGIN_SALT_CANARY,
	LOGIN_HASH_CANARY,
];
const leaks = (text: string): string[] =>
	everySecret.filter(
		(secret) => text.includes(secret) || text.includes(secret.slice(0, -4)) || text.includes(secret.slice(8, 40)),
	);

type Handler = (request: Request, context?: unknown) => Promise<Response> | Response;
const routeFiles = (dir: string): string[] =>
	fs
		.readdirSync(dir, { withFileTypes: true })
		.flatMap((entry) =>
			entry.isDirectory()
				? routeFiles(path.join(dir, entry.name))
				: entry.name === "route.ts"
					? [path.join(dir, entry.name)]
					: [],
		);
const API_ROOT = path.join(import.meta.dirname, "..", "app", "api");

describe("no route answers with a key or a sign-in token", () => {
	it("GET /api/keys shows the last four characters and the length, nothing more", async () => {
		const { GET } = await import("../app/api/keys/route.ts");
		const text = await (await GET()).text();
		assert.deepEqual(leaks(text), []);
		const rows = (JSON.parse(text) as { keys: { id: string; masked: string | null }[] }).keys;
		const row = rows.find((key) => key.id === "OPENROUTER_API_KEY");
		assert.equal(row?.masked, `…wxyz (${SECRETS.OPENROUTER_API_KEY!.length} chars)`);
		assert.ok(rows.some((key) => key.id === "SOME_UNKNOWN_VAR" && key.masked?.startsWith("…wxyz")));
	});

	it("a saved key is answered with its mask, never its value", async () => {
		const { PUT } = await import("../app/api/keys/[id]/route.ts");
		const fresh = "sk-or-v1-0123456789abcdef0123456789abcdef0123456789abcdef-NEWKEY";
		const response = await PUT(
			new Request("http://localhost/api/keys/OPENROUTER_API_KEY", {
				method: "PUT",
				body: JSON.stringify({ value: fresh }),
			}),
			{ params: Promise.resolve({ id: "OPENROUTER_API_KEY" }) },
		);
		const text = await response.text();
		assert.equal(response.status, 200);
		assert.ok(!text.includes(fresh) && !text.includes(fresh.slice(0, -4)));
		SECRETS.OPENROUTER_API_KEY = fresh;
	});

	it("no GET route returns one, however it is reached", async () => {
		const reached: string[] = [];
		await Promise.all(
			routeFiles(API_ROOT).map(async (file) => {
				const relative = path.relative(API_ROOT, file).split(path.sep).join("/");
				const handlers = (await import(pathToFileURL(file).href)) as Record<string, Handler>;
				if (!handlers.GET) return;
				const url = `http://localhost/api/${relative
					.replace(/\/?route\.ts$/, "")
					.replace(/\[\.\.\.\w+\]/, "x/y")
					.replace(/\[\w+\]/g, "nope")}`;
				const context = { params: Promise.resolve({ id: "nope", section: "agent", segment: ["x"] }) };
				let response: Response;
				try {
					response = await handlers.GET(new Request(url), context);
				} catch {
					return;
				}
				const type = response.headers.get("content-type") ?? "";
				if (type.includes("event-stream")) {
					await response.body?.cancel();
					return;
				}
				const text = await response.text();
				reached.push(relative);
				assert.deepEqual(leaks(text), [], `GET /api/${relative} returned a key or token`);
				for (const [name, value] of response.headers)
					assert.deepEqual(leaks(value), [], `GET /api/${relative} sent one in the ${name} header`);
			}),
		);
		assert.ok(reached.length > 25, `only ${reached.length} routes were reached`);
	});

	it("the subscription status shows who is connected and no token", async () => {
		const { subscriptionsResponse } = await import("../src/server/subscriptions.ts");
		const response = await subscriptionsResponse(
			new Request("http://localhost:3010/api/subscriptions", {
				headers: { "sec-fetch-site": "same-origin", "x-lanna-subscriptions": "1" },
			}),
		);
		const text = await response.text();
		assert.equal(response.status, 200);
		assert.deepEqual(leaks(text), []);
		const statuses = JSON.parse(text) as { id: string; connected: boolean }[];
		assert.deepEqual(
			statuses.map((s) => [s.id, s.connected]),
			[
				["chatgpt", true],
				["github-copilot-subscription", true],
				["xai-subscription", true],
			],
		);
	});

	it("a provider that echoes the key back in an error does not get it to the page", async () => {
		globalThis.fetch = (async (_url, init) =>
			new Response(`bad request: ${String((init?.headers as Record<string, string>)?.Authorization)}`, {
				status: 401,
			})) as typeof fetch;
		const { POST } = await import("../app/api/stt/route.ts");
		const response = await POST(
			new Request("http://localhost/api/stt?engine=deepgram", { method: "POST", body: new Uint8Array(64) }),
		);
		const text = await response.text();
		assert.equal(response.status, 502);
		assert.deepEqual(leaks(text), []);
		assert.match(text, /key hidden/);
	});
});

describe("redactSecrets", () => {
	it("removes every key the server holds, wherever it sits in the text", () => {
		const text = `a ${SECRETS.DEEPGRAM_API_KEY} b Token ${SECRETS.ELEVENLABS_API_KEY} c ${SECRETS.SOME_UNKNOWN_VAR} d ${PROXY_SECRET_CANARY} e ${YOUTUBE_PROXY_CANARY}`;
		const out = redactSecrets(text);
		assert.deepEqual(leaks(out), []);
		assert.equal(out, "a [key hidden] b Token [key hidden] c [key hidden] d [key hidden] e [key hidden]");
	});

	it("leaves ordinary text and a plain setting such as the Azure region alone", () => {
		assert.equal(
			redactSecrets("Azure Speech failed (401): quota exceeded"),
			"Azure Speech failed (401): quota exceeded",
		);
	});

	it("does not treat a short value as a secret to cut out of the text", () => {
		fs.writeFileSync(process.env.LANNA_AUTH_FILE!, JSON.stringify({ ...SECRETS, SHORT_VAR: "abc" }), { mode: 0o600 });
		assert.equal(redactSecrets("abc abc"), "abc abc");
	});
});
