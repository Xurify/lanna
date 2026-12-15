import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import { createRequire } from "node:module";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { BROWSER_ARGS, findBrowser, loadPuppeteer, sleep, table } from "./perf-harness.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const BENCH_MEDIA_ID = "sp_bench0000000000000001";

function parseArgs(argv) {
	const optionValue = (flag, fallback) => {
		const index = argv.indexOf(flag);
		return index >= 0 && index + 1 < argv.length ? argv[index + 1] : fallback;
	};
	return {
		idleSeconds: Math.max(5, Number(optionValue("--idle-sec", "30")) || 30),
		activeSeconds: Math.max(5, Number(optionValue("--active-sec", "15")) || 15),
		loadSeconds: Math.max(3, Number(optionValue("--load-sec", "8")) || 8),
		cycles: Math.max(2, Number(optionValue("--cycles", "5")) || 5),
		jsonOut: optionValue("--json", ""),
	};
}

function freePort() {
	return new Promise((resolve, reject) => {
		const server = net.createServer();
		server.once("error", reject);
		server.listen(0, "127.0.0.1", () => {
			const address = server.address();
			server.close(() => resolve(typeof address === "object" && address ? address.port : 0));
		});
	});
}

function killProcessTree(pid) {
	if (!pid) return;
	if (process.platform === "win32") {
		spawnSync("taskkill", ["/PID", String(pid), "/T", "/F"], { stdio: "ignore" });
	} else {
		try {
			process.kill(pid, "SIGTERM");
		} catch {
			// Process may have already exited.
		}
	}
}

function writeEldPreload(dir) {
	const preloadPath = path.join(dir, "eld-preload.cjs");
	const source = `
const fs = require("node:fs");
const path = require("node:path");
const { monitorEventLoopDelay } = require("node:perf_hooks");

const outDir = process.env.LANNA_BENCH_ELD_DIR;
const resetFile = process.env.LANNA_BENCH_ELD_RESET;
if (outDir) {
	const histogram = monitorEventLoopDelay({ resolution: 10 });
	histogram.enable();
	const outFile = path.join(outDir, "eld-" + process.pid + ".json");
	let lastResetStamp = 0;
	const toMs = (nanoseconds) => {
		if (!Number.isFinite(nanoseconds) || nanoseconds < 0) return 0;
		return Math.round((nanoseconds / 1e6) * 100) / 100;
	};
	const flush = () => {
		try {
			if (resetFile && fs.existsSync(resetFile)) {
				const stat = fs.statSync(resetFile);
				if (stat.mtimeMs !== lastResetStamp) {
					lastResetStamp = stat.mtimeMs;
					histogram.reset();
				}
			}
			const snapshot = {
				pid: process.pid,
				count: histogram.count,
				minMs: toMs(histogram.min),
				meanMs: toMs(histogram.mean),
				p50Ms: toMs(histogram.percentile(50)),
				p95Ms: toMs(histogram.percentile(95)),
				p99Ms: toMs(histogram.percentile(99)),
				maxMs: toMs(histogram.max),
			};
			fs.writeFileSync(outFile, JSON.stringify(snapshot));
		} catch {}
	};
	const timer = setInterval(flush, 200);
	timer.unref();
	process.on("exit", flush);
}
`;
	fs.writeFileSync(preloadPath, source, "utf8");
	return preloadPath;
}

function readBestEldSnapshot(eldDir) {
	const files = fs.readdirSync(eldDir).filter((name) => name.startsWith("eld-") && name.endsWith(".json"));
	const snapshots = [];
	for (const file of files) {
		try {
			snapshots.push(JSON.parse(fs.readFileSync(path.join(eldDir, file), "utf8")));
		} catch {
			// Skip half-written file.
		}
	}
	if (snapshots.length === 0) return null;
	snapshots.sort((left, right) => right.maxMs - left.maxMs || right.count - left.count);
	return snapshots[0];
}

async function startSeededProdServer() {
	if (!fs.existsSync(path.join(ROOT, ".next", "BUILD_ID"))) {
		throw new Error("Missing .next/BUILD_ID; run `bun run build` first.");
	}
	const scratchRoot = fs.mkdtempSync(path.join(os.tmpdir(), "lanna-runtime-health-"));
	const dataDir = path.join(scratchRoot, "data");
	const backupFolder = path.join(scratchRoot, "backup-copy");
	const eldDir = path.join(scratchRoot, "eld");
	const eldResetFile = path.join(scratchRoot, "eld-reset.flag");
	fs.mkdirSync(dataDir, { recursive: true });
	fs.mkdirSync(backupFolder, { recursive: true });
	fs.mkdirSync(eldDir, { recursive: true });

	const preloadPath = writeEldPreload(scratchRoot);
	const baseEnv = {
		...process.env,
		LANNA_DATA_DIR: dataDir,
		LANNA_AUTH_FILE: path.join(scratchRoot, "auth.json"),
		LANNA_IGNORE_ENV_KEYS: "1",
		NODE_ENV: "production",
	};
	delete baseEnv.LANNA_DESKTOP_SERVER;
	delete baseEnv.LANNA_DESKTOP_API_SECRET;

	for (const seedScript of ["demo-measured-minutes.ts", "seed-stories.ts", "seed-watch.ts"]) {
		const result = spawnSync(process.execPath, ["--import", "tsx", path.join(ROOT, "scripts", seedScript)], {
			cwd: ROOT,
			env: { ...baseEnv, NODE_ENV: "development" },
			encoding: "utf8",
		});
		if (result.status !== 0) {
			fs.rmSync(scratchRoot, { recursive: true, force: true });
			throw new Error(`Seed script ${seedScript} failed:\n${result.stderr || result.stdout}`);
		}
	}

	const audioDir = path.join(dataDir, "media", "audio");
	fs.mkdirSync(audioDir, { recursive: true });
	fs.writeFileSync(path.join(audioDir, `${BENCH_MEDIA_ID}.mp3`), Buffer.alloc(4 * 1024 * 1024, 0x41));
	fs.writeFileSync(path.join(audioDir, `${BENCH_MEDIA_ID}.jpg`), Buffer.alloc(64 * 1024, 0x42));

	const port = await freePort();
	const nextBin = createRequire(path.join(ROOT, "package.json")).resolve("next/dist/bin/next");
	const serverEnv = {
		...baseEnv,
		LANNA_BENCH_ELD_DIR: eldDir,
		LANNA_BENCH_ELD_RESET: eldResetFile,
		NODE_OPTIONS: `${process.env.NODE_OPTIONS ? `${process.env.NODE_OPTIONS} ` : ""}--require ${preloadPath}`,
	};
	const child = spawn(process.execPath, [nextBin, "start", "-H", "127.0.0.1", "-p", String(port)], {
		cwd: ROOT,
		env: serverEnv,
		stdio: ["ignore", "pipe", "pipe"],
	});
	let serverLog = "";
	child.stdout.on("data", (chunk) => {
		serverLog = (serverLog + chunk.toString()).slice(-6000);
	});
	child.stderr.on("data", (chunk) => {
		serverLog = (serverLog + chunk.toString()).slice(-6000);
	});

	const baseUrl = `http://127.0.0.1:${port}`;
	for (let attempt = 0; attempt < 200; attempt += 1) {
		try {
			const response = await fetch(`${baseUrl}/api/progress`, { signal: AbortSignal.timeout(3000) });
			if (response.ok) {
				return {
					baseUrl,
					scratchRoot,
					dataDir,
					backupFolder,
					eldDir,
					eldResetFile,
					stop() {
						killProcessTree(child.pid);
						fs.rmSync(scratchRoot, { recursive: true, force: true });
					},
				};
			}
		} catch {
			// Server still booting.
		}
		await sleep(250);
	}
	killProcessTree(child.pid);
	fs.rmSync(scratchRoot, { recursive: true, force: true });
	throw new Error(`Server did not become ready:\n${serverLog}`);
}

const CLIENT_INSTRUMENTATION = () => {
	const state = {
		activeEventSources: 0,
		totalEventSources: 0,
		intervals: new Map(),
		timeouts: new Map(),
	};
	window.__lannaBench = state;

	const NativeEventSource = window.EventSource;
	if (typeof NativeEventSource === "function") {
		class TrackedEventSource extends NativeEventSource {
			constructor(url, init) {
				super(url, init);
				this.__benchClosed = false;
				state.activeEventSources += 1;
				state.totalEventSources += 1;
			}
			close() {
				if (!this.__benchClosed) {
					this.__benchClosed = true;
					state.activeEventSources = Math.max(0, state.activeEventSources - 1);
				}
				return super.close();
			}
		}
		window.EventSource = TrackedEventSource;
	}

	const nativeSetInterval = window.setInterval.bind(window);
	const nativeClearInterval = window.clearInterval.bind(window);
	window.setInterval = function trackedSetInterval(callback, delay, ...rest) {
		const id = nativeSetInterval(callback, delay, ...rest);
		state.intervals.set(id, Number(delay) || 0);
		return id;
	};
	window.clearInterval = function trackedClearInterval(id) {
		state.intervals.delete(id);
		return nativeClearInterval(id);
	};

	const nativeSetTimeout = window.setTimeout.bind(window);
	const nativeClearTimeout = window.clearTimeout.bind(window);
	window.setTimeout = function trackedSetTimeout(callback, delay, ...rest) {
		let id;
		const wrapped =
			typeof callback === "function"
				? (...args) => {
						state.timeouts.delete(id);
						return callback(...args);
					}
				: callback;
		id = nativeSetTimeout(wrapped, delay, ...rest);
		state.timeouts.set(id, Number(delay) || 0);
		return id;
	};
	window.clearTimeout = function trackedClearTimeout(id) {
		state.timeouts.delete(id);
		return nativeClearTimeout(id);
	};
};

async function waitForRouteSettled(page) {
	await page
		.waitForFunction(() => !document.querySelector('[data-testid="route-loading"]'), { timeout: 10_000 })
		.catch(() => {});
	await sleep(300);
}

async function measureWindowRequests(page, durationMs) {
	const counts = new Map();
	let total = 0;
	const onRequest = (request) => {
		const url = request.url();
		if (!url.startsWith("http://") && !url.startsWith("https://")) return;
		const parsed = new URL(url);
		const key = `${request.method()} ${parsed.pathname}${parsed.search}`;
		counts.set(key, (counts.get(key) ?? 0) + 1);
		total += 1;
	};
	page.on("request", onRequest);
	try {
		await sleep(durationMs);
	} finally {
		page.off("request", onRequest);
	}
	const breakdown = [...counts.entries()].sort((left, right) => right[1] - left[1]);
	return { total, breakdown };
}

async function measureIdleChatter(browser, baseUrl, idleSeconds, activeSeconds) {
	const page = await browser.newPage();
	await page.setViewport({ width: 1280, height: 800 });
	const results = [];
	const durationMs = idleSeconds * 1000;
	const activeMs = activeSeconds * 1000;

	try {
		await page.goto(`${baseUrl}/`, { waitUntil: "load" });
		await waitForRouteSettled(page);
		await sleep(3500);
		const home = await measureWindowRequests(page, durationMs);
		results.push({ surface: "/ (Today)", mode: "idle", seconds: idleSeconds, ...home });

		await page.goto(`${baseUrl}/read`, { waitUntil: "load" });
		await waitForRouteSettled(page);
		await sleep(1500);
		const read = await measureWindowRequests(page, durationMs);
		results.push({ surface: "/read (Shelf)", mode: "idle", seconds: idleSeconds, ...read });

		await page.goto(`${baseUrl}/`, { waitUntil: "load" });
		await waitForRouteSettled(page);
		await page.waitForSelector('[data-testid="settings-entry"]', { timeout: 10_000 });
		await page.click('[data-testid="settings-entry"]');
		await page.waitForSelector('[data-testid="settings-dialog"]', { timeout: 10_000 });

		const openSettingsTab = async (tabId, sectionId) => {
			const selector = `[data-testid="settings-nav-${tabId}"]`;
			await page.waitForSelector(selector, { timeout: 10_000 });
			await page.$eval(selector, (element) => element.scrollIntoView({ block: "center" }));
			await page.click(selector);
			await page.waitForSelector(`[data-testid="section-${sectionId}"]`, { timeout: 10_000 });
		};

		await openSettingsTab("backup", "backup");
		await sleep(2000);
		const backup = await measureWindowRequests(page, durationMs);
		results.push({ surface: "Settings -> Backup", mode: "idle", seconds: idleSeconds, ...backup });

		await openSettingsTab("devices", "devices");
		await sleep(1500);
		const devices = await measureWindowRequests(page, durationMs);
		results.push({ surface: "Settings -> Devices", mode: "idle", seconds: idleSeconds, ...devices });

		await openSettingsTab("keys", "keys");
		await sleep(1500);
		const subscriptions = await measureWindowRequests(page, durationMs);
		results.push({ surface: "Settings -> Keys/Subs", mode: "idle", seconds: idleSeconds, ...subscriptions });

		// Active waiting state: Devices with a live pairing code waiting for a phone.
		await openSettingsTab("devices", "devices");
		await page.waitForSelector('[data-testid="devices-toggle"]', { timeout: 10_000 });
		const enabledAlready = await page.$eval(
			'[data-testid="devices-toggle"]',
			(element) => element.getAttribute("aria-checked") === "true",
		);
		if (!enabledAlready) {
			await page.click('[data-testid="devices-toggle"]');
			await page.waitForSelector('[data-testid="devices-make-code"]', { timeout: 10_000 });
		}
		await page.$eval('[data-testid="devices-make-code"]', (element) => element.scrollIntoView({ block: "center" }));
		await page.click('[data-testid="devices-make-code"]');
		await page.waitForSelector('[data-testid="devices-code"]', { timeout: 10_000 });
		await sleep(500);
		const devicesPairing = await measureWindowRequests(page, activeMs);
		results.push({ surface: "Devices (active code)", mode: "active", seconds: activeSeconds, ...devicesPairing });

		// Turn remote access back off so later checks stay unauthenticated-free on loopback.
		await page.evaluate(async () => {
			await fetch("/api/access", {
				method: "PUT",
				headers: { "content-type": "application/json" },
				body: JSON.stringify({ enabled: false }),
			});
		});
	} finally {
		await page.close();
	}
	return results;
}

function openSseConnection(baseUrl) {
	const parsed = new URL(`${baseUrl}/api/events`);
	let eventsReceived = 0;
	const request = http.request({
		host: parsed.hostname,
		port: parsed.port,
		path: parsed.pathname,
		method: "GET",
		headers: { accept: "text/event-stream" },
	});
	request.on("response", (response) => {
		response.on("data", () => {
			eventsReceived += 1;
		});
	});
	request.on("error", () => {});
	request.end();
	return {
		close: () => request.destroy(),
		count: () => eventsReceived,
	};
}

async function measureServerEventLoopLag(server, loadSeconds) {
	const { baseUrl, backupFolder, eldDir, eldResetFile } = server;
	const widgetResponse = await fetch(`${baseUrl}/api/declare-widget`, {
		method: "POST",
		headers: { "content-type": "text/plain" },
		body: "text: bench widget",
		signal: AbortSignal.timeout(10_000),
	});
	const widgetBody = await widgetResponse.json();
	const widgetUrl = widgetBody.url;

	await fetch(`${baseUrl}/api/backup`, {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: JSON.stringify({ action: "use-folder", folder: backupFolder }),
		signal: AbortSignal.timeout(10_000),
	});

	fs.writeFileSync(eldResetFile, String(Date.now()), "utf8");
	await sleep(400);

	const sseConnections = [openSseConnection(baseUrl), openSseConnection(baseUrl)];
	const endpoints = [
		{ path: "/", headers: {} },
		{ path: "/read", headers: {} },
		{ path: "/curriculum", headers: {} },
		{ path: "/progress", headers: {} },
		{ path: "/api/read", headers: {} },
		{ path: "/api/read/audio", headers: {} },
		{ path: "/api/backup", headers: {} },
		{ path: "/api/usage", headers: {} },
		{ path: "/api/access", headers: {} },
		{ path: "/api/reminders/schedule?tz=0", headers: {} },
		{ path: `/api/watch/audio?id=${BENCH_MEDIA_ID}`, headers: { range: "bytes=0-524287" } },
		{ path: `/api/watch/audio?id=${BENCH_MEDIA_ID}`, headers: {} },
		{ path: `/api/watch/audio?id=${BENCH_MEDIA_ID}&cover=1`, headers: {} },
		{ path: widgetUrl, headers: {} },
	];

	let completed = 0;
	let errors = 0;
	const deadline = Date.now() + loadSeconds * 1000;

	const backupUploadPromise = fetch(`${baseUrl}/api/backup`, {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: JSON.stringify({ action: "upload", place: "folder" }),
		signal: AbortSignal.timeout(15_000),
	}).catch(() => {});

	const worker = async (workerIndex) => {
		let step = workerIndex;
		while (Date.now() < deadline) {
			const target = endpoints[step % endpoints.length];
			step += 1;
			try {
				const response = await fetch(`${baseUrl}${target.path}`, {
					headers: target.headers,
					signal: AbortSignal.timeout(15_000),
				});
				await response.arrayBuffer();
				if (response.status >= 500) errors += 1;
				else completed += 1;
			} catch {
				errors += 1;
			}
		}
	};

	await Promise.all([backupUploadPromise, ...Array.from({ length: 6 }, (_, index) => worker(index))]);
	await sleep(350);
	for (const connection of sseConnections) connection.close();

	const eld = readBestEldSnapshot(eldDir);
	return { completed, errors, eld };
}

async function measureClientNavigationCycles(browser, baseUrl, cycles) {
	const page = await browser.newPage();
	await page.setViewport({ width: 1280, height: 800 });
	await page.evaluateOnNewDocument(CLIENT_INSTRUMENTATION);
	const cdp = await page.createCDPSession();
	await cdp.send("Performance.enable");

	const snapshots = [];
	try {
		await page.goto(`${baseUrl}/`, { waitUntil: "load" });
		await page.waitForSelector('nav[aria-label="Main"] a[data-testid$="-door"]', { timeout: 10_000 });
		await waitForRouteSettled(page);

		const doors = await page.$$eval('nav[aria-label="Main"] a[data-testid$="-door"]', (anchors) =>
			anchors.map((anchor) => ({
				testid: anchor.dataset.testid,
				path: anchor.pathname,
			})),
		);

		for (let cycle = 1; cycle <= cycles; cycle += 1) {
			for (const door of doors) {
				const selector = `nav[aria-label="Main"] a[data-testid="${door.testid}"]`;
				const clicked = await page
					.$eval(selector, (anchor) => {
						anchor.scrollIntoView({ block: "center" });
						anchor.click();
						return true;
					})
					.catch(() => false);
				if (!clicked) continue;
				await page
					.waitForFunction((expectedPath) => location.pathname === expectedPath, { timeout: 10_000 }, door.path)
					.catch(() => {});
				await waitForRouteSettled(page);
			}
			await cdp.send("HeapProfiler.collectGarbage");
			await sleep(200);
			const { metrics } = await cdp.send("Performance.getMetrics");
			const metricMap = new Map(metrics.map((item) => [item.name, item.value]));
			const bench = await page.evaluate(() => ({
				activeEventSources: window.__lannaBench.activeEventSources,
				totalEventSources: window.__lannaBench.totalEventSources,
				activeIntervals: window.__lannaBench.intervals.size,
				activeTimeouts: window.__lannaBench.timeouts.size,
				intervalDelays: [...window.__lannaBench.intervals.values()].sort((left, right) => left - right),
			}));
			snapshots.push({
				cycle,
				heapMb: Math.round(((metricMap.get("JSHeapUsedSize") ?? 0) / (1024 * 1024)) * 100) / 100,
				domNodes: Math.round(metricMap.get("Nodes") ?? 0),
				eventListeners: Math.round(metricMap.get("JSEventListeners") ?? 0),
				...bench,
			});
		}
	} finally {
		await page.close();
	}
	return snapshots;
}

async function main() {
	const options = parseArgs(process.argv.slice(2));
	const puppeteer = loadPuppeteer();
	const server = await startSeededProdServer();
	const browser = await puppeteer.launch({
		executablePath: findBrowser(),
		headless: true,
		args: BROWSER_ARGS,
	});

	try {
		console.log(
			`Runtime health benchmark (${server.baseUrl}, idle=${options.idleSeconds}s, active=${options.activeSeconds}s, load=${options.loadSeconds}s, cycles=${options.cycles})`,
		);
		const idle = await measureIdleChatter(browser, server.baseUrl, options.idleSeconds, options.activeSeconds);
		console.log("\n1. Idle & Waiting-State Network Chatter");
		console.log(
			table(
				idle.map((entry) => [
					entry.surface,
					entry.mode,
					`${entry.seconds}s`,
					String(entry.total),
					entry.breakdown
						.slice(0, 3)
						.map(([endpoint, count]) => `${count}x ${endpoint}`)
						.join("; ") || "(none)",
				]),
				["surface", "mode", "window", "requests", "top endpoints"],
			),
		);

		const serverLag = await measureServerEventLoopLag(server, options.loadSeconds);
		console.log("\n2. Server Event-Loop Delay Under Concurrent Page + API Load");
		const eld = serverLag.eld;
		console.log(
			table(
				[
					[
						String(serverLag.completed),
						String(serverLag.errors),
						eld ? `${eld.p50Ms} ms` : "-",
						eld ? `${eld.p95Ms} ms` : "-",
						eld ? `${eld.maxMs} ms` : "-",
						eld ? `${eld.meanMs} ms` : "-",
					],
				],
				["completed", "errors", "p50", "p95", "max", "mean"],
			),
		);

		const navCycles = await measureClientNavigationCycles(browser, server.baseUrl, options.cycles);
		console.log("\n3. Client Resource & Leak Check (Full Sidebar Navigation Cycles)");
		console.log(
			table(
				navCycles.map((row) => [
					`Cycle ${row.cycle}`,
					`${row.heapMb.toFixed(2)} MB`,
					String(row.domNodes),
					String(row.eventListeners),
					`${row.activeEventSources}/${row.totalEventSources}`,
					String(row.activeIntervals),
					String(row.activeTimeouts),
					row.intervalDelays.join(",") || "-",
				]),
				["cycle", "js heap", "dom nodes", "listeners", "es active/total", "intervals", "timeouts", "interval ms"],
			),
		);

		const report = {
			generatedAt: new Date().toISOString(),
			options,
			idle,
			serverLag,
			navCycles,
		};
		if (options.jsonOut) {
			fs.writeFileSync(path.resolve(options.jsonOut), `${JSON.stringify(report, null, 2)}\n`, "utf8");
			console.log(`\nSaved JSON report to ${path.resolve(options.jsonOut)}`);
		}
	} finally {
		await browser.close().catch(() => {});
		server.stop();
	}
}

main().catch((error) => {
	console.error(error);
	process.exit(1);
});
