// Starts the packaged server the way the desktop app does, on an empty profile, and opens its main pages.
//
//   smoke-server.mjs [--electron]    with Electron's own Node instead of this one

import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import { createRequire } from "node:module";
import net from "node:net";
import path from "node:path";
import { withCleanHome } from "./lib/clean-home.mjs";
import { checkProviders } from "./smoke-provider-runtime.mjs";

const { waitUntilUp } = createRequire(import.meta.url)("../electron/server-ready.cjs");

const SERVER = path.join(import.meta.dirname, "..", ".next", "standalone");
const ANSWER_LIMIT_MS = 10_000;
const LOG_LINES_SHOWN = 40;
const PAGES = ["/", "/start", "/curriculum", "/review", "/read", "/watch", "/words", "/progress"];
const APIS = ["/api/models", "/api/settings", "/api/read", "/api/watch"];

function freePort() {
	return new Promise((resolve, reject) => {
		const probe = net.createServer().once("error", reject);
		probe.listen(0, "127.0.0.1", () => {
			const { port } = probe.address();
			probe.close(() => resolve(port));
		});
	});
}

function statusOf(address, headers = {}) {
	return new Promise((resolve, reject) => {
		http
			.get(address, { headers, timeout: ANSWER_LIMIT_MS }, (answer) => {
				answer.resume();
				resolve(answer.statusCode);
			})
			.once("timeout", () => reject(new Error(`${address} did not answer in time`)))
			.once("error", reject);
	});
}

async function openEverything(address) {
	// An empty profile is sent to /start.
	const wanted = [...PAGES.map((route) => [route, [200, 307]]), ...APIS.map((route) => [route, [200]])];
	await Promise.all(
		wanted.map(async ([route, statuses]) => {
			const status = await statusOf(address + route);
			if (!statuses.includes(status)) throw new Error(`${route} answered ${status}`);
		}),
	);
	// Another site can point its own name at 127.0.0.1; the server must not answer to that name.
	const stranger = await statusOf(`${address}/api/settings`, { host: "elsewhere.example" });
	if (stranger !== 401 && stranger !== 403) throw new Error(`a foreign Host header was answered with ${stranger}`);
	if (fs.existsSync(path.join(SERVER, "data"))) throw new Error("the server wrote data/ beside its own code");
	return wanted.length;
}

function checkServer(runtime) {
	return withCleanHome(async ({ env }) => {
		const port = await freePort();
		const address = `http://127.0.0.1:${port}`;
		const log = [];
		const server = spawn(runtime, [path.join(SERVER, "server.js")], {
			cwd: SERVER,
			env: { ...env, PORT: String(port), HOSTNAME: "127.0.0.1" },
			stdio: ["ignore", "pipe", "pipe"],
		});
		const ended = new Promise((resolve) => server.once("exit", resolve));
		for (const output of [server.stdout, server.stderr]) output.on("data", (chunk) => log.push(String(chunk)));
		try {
			const started = performance.now();
			await waitUntilUp(address, { child: server });
			const startMs = Math.round(performance.now() - started);
			return `the packaged server starts in ${startMs} ms and answers on ${await openEverything(address)} routes`;
		} catch (error) {
			const lines = log.join("").trimEnd().split("\n").slice(-LOG_LINES_SHOWN);
			throw new Error(`${error.message}\n\nThe server's last lines:\n${lines.join("\n")}`, { cause: error });
		} finally {
			server.kill("SIGKILL");
			await ended;
		}
	});
}

const runtime = process.argv.includes("--electron") ? createRequire(import.meta.url)("electron") : process.execPath;
if (!fs.existsSync(path.join(SERVER, "server.js"))) {
	console.error("There is no packaged server yet. Run `bun run build` first.");
	process.exit(1);
}
const results = await Promise.allSettled([checkServer(runtime), checkProviders(SERVER, runtime)]);
for (const { value, reason } of results)
	if (reason) console.error(reason);
	else console.log(value);
if (results.some(({ status }) => status === "rejected")) process.exitCode = 1;
