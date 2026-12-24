import { spawn } from "node:child_process";
import * as fs from "node:fs";
import * as http from "node:http";
import { createRequire } from "node:module";
import * as net from "node:net";
import * as os from "node:os";
import * as path from "node:path";
import { probeEnv, verifyProviderRuntimeAsync } from "./smoke-provider-runtime.mjs";

const ROOT = path.resolve(import.meta.dirname, "..");
const argv = process.argv.slice(2);
const standaloneFlagIndex = argv.indexOf("--standalone");
const STANDALONE =
	standaloneFlagIndex >= 0 && argv[standaloneFlagIndex + 1]
		? path.resolve(argv[standaloneFlagIndex + 1])
		: path.join(ROOT, ".next", "standalone");
const SERVER = path.join(STANDALONE, "server.js");
const ELECTRON_MODE = argv.includes("--electron");
const SKIP_PROVIDER = argv.includes("--skip-provider");
const RUNTIME = ELECTRON_MODE ? createRequire(import.meta.url)("electron") : process.execPath;

const POLL_MS = 25;
const BOOT_TIMEOUT_MS = 30_000;
const PROBES = ["/start", "/api/models", "/api/settings"];

if (!fs.existsSync(SERVER)) {
	console.error("[smoke-server] .next/standalone/server.js missing — run next build first.");
	process.exit(1);
}

function freePort() {
	return new Promise((resolve, reject) => {
		const server = net.createServer();
		server.listen(0, "127.0.0.1", () => {
			const address = server.address();
			server.close(() => resolve(typeof address === "object" && address ? address.port : 0));
		});
		server.on("error", reject);
	});
}

function get(url) {
	return new Promise((resolve) => {
		const request = http.get(url, (response) => {
			response.resume();
			resolve({ status: response.statusCode ?? 0, location: response.headers.location ?? "" });
		});
		request.on("error", () => resolve({ status: 0, location: "" }));
		request.setTimeout(5000, () => {
			request.destroy();
			resolve({ status: 0, location: "" });
		});
	});
}

function isFirstRunRedirect(response) {
	return response.status === 307 && new URL(response.location, "http://127.0.0.1").pathname === "/start";
}

async function main() {
	const providerPromise = SKIP_PROVIDER ? Promise.resolve() : verifyProviderRuntimeAsync(STANDALONE, RUNTIME);
	providerPromise.catch(() => {});

	const port = await freePort();
	const url = `http://127.0.0.1:${port}`;
	const home = fs.mkdtempSync(path.join(os.tmpdir(), "lanna-smoke-"));
	const dataDir = path.join(home, "data");
	const authFile = path.join(home, "auth.json");
	fs.writeFileSync(authFile, "{}\n", "utf-8");

	const tail = [];
	let tailBytes = 0;
	let signalReady = null;
	const readySignal = new Promise((resolve) => {
		signalReady = resolve;
	});
	const keep = (buffer) => {
		const text = buffer.toString();
		if (/Ready in|Listening on/i.test(text) && signalReady) {
			signalReady();
			signalReady = null;
		}
		for (const line of text.split("\n")) {
			tail.push(line);
			tailBytes += line.length + 1;
		}
		while (tailBytes > 16_000 && tail.length > 2) {
			tailBytes -= tail[0].length + 1;
			tail.shift();
		}
	};
	const dumpTail = () => {
		console.error(`--- server log tail ${"-".repeat(20)}`);
		for (const line of tail.slice(-40)) if (line.trim()) console.error(`    ${line}`);
	};

	console.log(`[smoke-server] runtime: ${ELECTRON_MODE ? "Electron bundled Node" : "host Node"}`);
	const child = spawn(RUNTIME, [SERVER], {
		cwd: STANDALONE,
		env: {
			...probeEnv(process.env, home),
			...(ELECTRON_MODE ? { ELECTRON_RUN_AS_NODE: "1" } : {}),
			NODE_ENV: "production",
			PORT: String(port),
			HOSTNAME: "127.0.0.1",
			LANNA_DATA_DIR: dataDir,
			LANNA_AUTH_FILE: authFile,
		},
		stdio: ["ignore", "pipe", "pipe"],
	});
	let exited = false;
	child.stdout.on("data", keep);
	child.stderr.on("data", keep);
	child.on("exit", () => {
		exited = true;
		if (signalReady) {
			signalReady();
			signalReady = null;
		}
	});

	const kill = () =>
		new Promise((resolve) => {
			if (exited) return resolve();
			const done = () => {
				clearTimeout(forceKill);
				resolve();
			};
			child.once("exit", done);
			child.kill("SIGTERM");
			const forceKill = setTimeout(() => {
				if (!exited) {
					try {
						child.kill("SIGKILL");
					} catch {}
				}
				done();
			}, 3000);
			forceKill.unref();
		});

	let failed = null;
	try {
		let boot = { status: 0, location: "" };
		const deadline = Date.now() + BOOT_TIMEOUT_MS;
		while (Date.now() < deadline) {
			if (exited) throw new Error(`server exited before answering on ${url}`);
			boot = await get(url);
			if (boot.status === 200 || isFirstRunRedirect(boot)) break;
			if (boot.status >= 400) break;
			await Promise.race([readySignal, new Promise((resolve) => setTimeout(resolve, POLL_MS))]);
		}
		if (boot.status !== 200 && !isFirstRunRedirect(boot)) {
			throw new Error(`server never answered on ${url} (last status: ${boot.status} ${boot.location})`);
		}
		console.log(
			`[smoke-server] boot ok: GET / → ${boot.status}${boot.status === 200 ? "" : ` → ${boot.location} (first run)`} (${url})`,
		);

		const probeResults = await Promise.all(
			PROBES.map(async (route) => {
				const { status } = await get(url + route);
				return { route, status };
			}),
		);
		for (const { route, status } of probeResults) {
			if (status !== 200) throw new Error(`GET ${route} → ${status} (expected 200)`);
			console.log(`[smoke-server] GET ${route} → 200`);
		}

		await providerPromise;
	} catch (error) {
		failed = error;
		await providerPromise.catch(() => {});
	} finally {
		await kill();
		try {
			fs.rmSync(home, { recursive: true, force: true });
		} catch {}
	}

	if (failed) {
		console.error(`[smoke-server] FAIL: ${failed.message}`);
		dumpTail();
		process.exit(1);
	}
	console.log("[smoke-server] smoke passed — the packaged server boots and serves.");
}

main().catch((error) => {
	console.error(`[smoke-server] FAIL: ${error.message}`);
	process.exit(1);
});
