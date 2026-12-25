import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { describe, it } from "node:test";
import { unstable_doesMiddlewareMatch as proxySees } from "next/experimental/testing/server";
import { NextRequest } from "next/server";
import { config, proxy } from "../proxy.ts";
import { desktopAPIAuthorized } from "../src/server/desktop-access.ts";
import { patchEnv } from "./helpers/globals.ts";

const { desktopAPIHeaders, trustedSender, HEADER } = createRequire(import.meta.url)("../electron/desktop-api.cjs");

const APP = "http://127.0.0.1:12345";
const ELSEWHERE = "https://elsewhere.invalid";
const SECRET = "a".repeat(64);

function appWindow() {
	const mainFrame = { url: `${APP}/chat/new` };
	const webContents = { id: 5, mainFrame, isDestroyed: () => false };
	const request = {
		url: `${APP}/api/settings`,
		webContentsId: 5,
		webContents,
		frame: mainFrame,
		initiatorOrigin: APP,
		requestHeaders: { "X-Lanna-Desktop": "forged" },
	};
	return { mainFrame, webContents, request, windows: [{ webContents, isDestroyed: () => false }] };
}

describe("the desktop window's secret", () => {
	it("goes with an API request of the app's own page", () => {
		const { request, windows } = appWindow();
		assert.deepEqual(desktopAPIHeaders(request, APP, SECRET, windows), { [HEADER]: SECRET });
		assert.deepEqual(desktopAPIHeaders(request, APP, null, windows), {});
	});

	it("never goes anywhere else, and a forged one is taken off", () => {
		const { request, windows, webContents } = appWindow();
		const strangers = {
			"another site": { url: `${ELSEWHERE}/api/settings` },
			"another port": { url: "http://127.0.0.1:12346/api/settings" },
			"a page address": { url: `${APP}/chat/new` },
			"an address with a login": { url: "http://me@127.0.0.1:12345/api/settings" },
			"a copied frame": { frame: { url: `${APP}/chat/new` } },
			"a frame inside the page": { frame: { url: "about:srcdoc" } },
			"no frame": { frame: null },
			"another window": { webContentsId: 6 },
			"other contents": { webContents: { ...webContents } },
			"another site's script": { initiatorOrigin: ELSEWHERE },
			"a sandboxed script": { initiatorOrigin: "null" },
		};
		for (const [name, change] of Object.entries(strangers))
			assert.deepEqual(desktopAPIHeaders({ ...request, ...change }, APP, SECRET, windows), {}, name);
		assert.deepEqual(desktopAPIHeaders(request, APP, SECRET, []), {}, "a closed window");
	});

	it("stops when the window has gone to another site", () => {
		const { request, windows, mainFrame } = appWindow();
		mainFrame.url = `${ELSEWHERE}/`;
		assert.deepEqual(desktopAPIHeaders(request, APP, SECRET, windows), {});
	});
});

describe("a message to the desktop shell", () => {
	it("counts only from the main frame while it shows the app", () => {
		const { webContents, mainFrame, windows } = appWindow();
		const BrowserWindow = { fromWebContents: (sender: unknown) => (sender === webContents ? windows[0] : null) };
		const trusts = (senderFrame: object) => trustedSender({ sender: webContents, senderFrame }, APP, BrowserWindow);
		assert.equal(trusts(mainFrame), true);
		assert.equal(trusts({ ...mainFrame }), false);
		mainFrame.url = ELSEWHERE;
		assert.equal(trusts(mainFrame), false);
	});
});

describe("the desktop server", () => {
	const desktop = { LANNA_DESKTOP_SERVER: "1", LANNA_DESKTOP_API_SECRET: SECRET };
	const allows = (sent: string | null, env: Record<string, string>) =>
		desktopAPIAuthorized(new Headers(sent === null ? {} : { [HEADER]: sent }), env);

	it("answers only the right secret, and refuses everyone when it has none", () => {
		assert.equal(allows(SECRET, desktop), true);
		for (const wrong of [null, "", "wrong", `${SECRET}, ${SECRET}`]) assert.equal(allows(wrong, desktop), false);
		assert.equal(allows(SECRET, { LANNA_DESKTOP_SERVER: "1" }), false);
		assert.equal(allows(null, {}), true, "a server opened in a browser needs no secret");
	});

	it("refuses every method without it", async () => {
		const restore = patchEnv(desktop);
		const statusOf = async (method: string, headers = {}) =>
			(await proxy(new NextRequest(`${APP}/api/settings`, { method, headers }))).status;
		for (const method of ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"])
			assert.deepEqual([await statusOf(method), await statusOf(method, { [HEADER]: SECRET })], [403, 200], method);
		restore();
	});

	it("checks the API and the pages, not the static files", () => {
		const sees = (address: string) => proxySees({ config, nextConfig: {}, url: APP + address });
		for (const address of ["/api/events", "/api/chats/chat_a/markdown", "/chat/new"]) assert.ok(sees(address), address);
		for (const address of ["/_next/static/chunks/app.js", "/icons/icon-192.png", "/manifest.webmanifest"])
			assert.ok(!sees(address), address);
	});
});
