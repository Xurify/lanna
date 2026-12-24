import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import { createRequire } from "node:module";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
const yaml = require("js-yaml");

const CORE_BOOT_ROUTES = [
	"/start",
	"/curriculum",
	"/review",
	"/read",
	"/watch",
	"/words",
	"/progress",
	"/api/models",
	"/api/settings",
	"/api/read",
	"/api/watch",
];

function extractMatches(source, regex) {
	const results = new Set();
	for (const match of source.matchAll(regex)) {
		if (match[1]) results.add(match[1]);
	}
	return results;
}

export function extractPreloadChannels(preloadSource) {
	return {
		invoke: extractMatches(preloadSource, /ipcRenderer\.invoke\(\s*["'](lanna:[^"']+)["']/g),
		send: extractMatches(preloadSource, /ipcRenderer\.send\(\s*["'](lanna:[^"']+)["']/g),
		on: extractMatches(preloadSource, /ipcRenderer\.on\(\s*["'](lanna:[^"']+)["']/g),
	};
}

export function extractMainChannels(mainSources) {
	const combined = mainSources.join("\n");
	return {
		handle: extractMatches(combined, /ipcMain\.handle\(\s*["'](lanna:[^"']+)["']/g),
		on: extractMatches(combined, /ipcMain\.on\(\s*["'](lanna:[^"']+)["']/g),
		send: extractMatches(combined, /\.(?:webContents|sender)\.send\(\s*["'](lanna:[^"']+)["']/g),
	};
}

export function collectRuntimeDeps(rootPkgName, nodeModulesDir) {
	const visited = new Set();
	const missing = [];
	const queue = [rootPkgName];

	while (queue.length > 0) {
		const pkgName = queue.shift();
		if (!pkgName || visited.has(pkgName)) continue;
		visited.add(pkgName);
		const pkgJsonPath = path.join(nodeModulesDir, ...pkgName.split("/"), "package.json");
		if (!fs.existsSync(pkgJsonPath)) {
			missing.push(pkgName);
			continue;
		}
		const pkgJson = JSON.parse(fs.readFileSync(pkgJsonPath, "utf8"));
		for (const depName of Object.keys(pkgJson.dependencies ?? {})) {
			if (!visited.has(depName)) queue.push(depName);
		}
	}

	return { deps: [...visited].sort(), missing };
}

export function verifyDesktopStatic(root = ROOT) {
	const issues = [];
	const record = (area, message) => issues.push({ area, message });

	const builderPath = path.join(root, "electron-builder.yml");
	if (!fs.existsSync(builderPath)) {
		return {
			ok: false,
			issues: [{ area: "config", message: "electron-builder.yml is missing" }],
			stats: { updaterDepsChecked: 0, ipcInvokeChannels: 0, ipcSendChannels: 0, ipcPushChannels: 0 },
		};
	}
	const config = yaml.load(fs.readFileSync(builderPath, "utf8"));

	const files = Array.isArray(config?.files) ? config.files : [];
	if (files[0] !== "!**/*") {
		record("packaging", 'electron-builder.yml files[0] must be "!**/*" to avoid sweeping node_modules into app.asar');
	}

	const nodeModulesDir = path.join(root, "node_modules");
	const { deps: updaterDeps, missing: missingInstalled } = collectRuntimeDeps("electron-updater", nodeModulesDir);
	for (const depName of missingInstalled) {
		record("packaging", `electron-updater runtime dependency "${depName}" is not installed in node_modules`);
	}
	const allowedNodeModules = new Set(
		files
			.filter((pattern) => typeof pattern === "string" && pattern.startsWith("node_modules/"))
			.map((pattern) => pattern.replace(/^node_modules\//, "").replace(/\/\*\*\/\*$/, "")),
	);
	for (const depName of updaterDeps) {
		if (!allowedNodeModules.has(depName)) {
			record(
				"packaging",
				`electron-updater transitive dependency "${depName}" is missing from electron-builder.yml files allowlist`,
			);
		}
	}

	const resourceEntries = [
		...(Array.isArray(config?.extraResources) ? config.extraResources : []),
		...(Array.isArray(config?.mac?.extraResources) ? config.mac.extraResources : []),
		...(Array.isArray(config?.win?.extraResources) ? config.win.extraResources : []),
		...(Array.isArray(config?.linux?.extraResources) ? config.linux.extraResources : []),
	];
	for (const resource of resourceEntries) {
		const sourceRel = typeof resource === "string" ? resource : resource?.from;
		if (!sourceRel || sourceRel === ".next" || sourceRel.startsWith(".next/")) continue;
		if (!fs.existsSync(path.join(root, sourceRel))) {
			record("packaging", `extraResources source missing on disk: ${sourceRel}`);
		}
	}

	const staticAssetPaths = [
		config?.mac?.icon,
		config?.mac?.entitlements,
		config?.dmg?.background,
		config?.win?.icon,
		config?.linux?.icon,
		config?.beforePack,
		config?.afterPack,
	].filter((entry) => typeof entry === "string");
	for (const assetRel of staticAssetPaths) {
		if (!fs.existsSync(path.join(root, assetRel))) {
			record("packaging", `electron-builder asset missing on disk: ${assetRel}`);
		}
	}

	const electronDir = path.join(root, "electron");
	const preloadPath = path.join(electronDir, "preload.cjs");
	const mainPath = path.join(electronDir, "main.cjs");
	const preloadSource = fs.readFileSync(preloadPath, "utf8");
	const electronFiles = fs
		.readdirSync(electronDir)
		.filter((name) => name.endsWith(".cjs") && name !== "preload.cjs")
		.map((name) => fs.readFileSync(path.join(electronDir, name), "utf8"));

	const preloadChannels = extractPreloadChannels(preloadSource);
	const mainChannels = extractMainChannels(electronFiles);

	for (const channel of preloadChannels.invoke) {
		if (!mainChannels.handle.has(channel)) {
			record("ipc", `preload invokes "${channel}" but no ipcMain.handle("${channel}") was found in electron/*.cjs`);
		}
	}
	for (const channel of mainChannels.handle) {
		if (!preloadChannels.invoke.has(channel)) {
			record("ipc", `ipcMain.handle("${channel}") has no matching ipcRenderer.invoke in electron/preload.cjs`);
		}
	}
	for (const channel of preloadChannels.send) {
		if (!mainChannels.on.has(channel)) {
			record("ipc", `preload sends "${channel}" but no ipcMain.on("${channel}") was found in electron/*.cjs`);
		}
	}
	for (const channel of mainChannels.on) {
		if (!preloadChannels.send.has(channel)) {
			record("ipc", `ipcMain.on("${channel}") has no matching ipcRenderer.send in electron/preload.cjs`);
		}
	}
	for (const channel of preloadChannels.on) {
		if (!mainChannels.send.has(channel)) {
			record("ipc", `preload listens on "${channel}" but no webContents/sender.send("${channel}") was found`);
		}
	}
	for (const channel of mainChannels.send) {
		if (!preloadChannels.on.has(channel)) {
			record("ipc", `main sends "${channel}" but preload does not listen on it`);
		}
	}

	const mainSource = fs.readFileSync(mainPath, "utf8");
	for (const requiredFlag of [
		"contextIsolation: true",
		"sandbox: true",
		"nodeIntegration: false",
		'HOSTNAME: "127.0.0.1"',
	]) {
		if (!mainSource.includes(requiredFlag)) {
			record("security", `electron/main.cjs is missing required guard: ${requiredFlag}`);
		}
	}

	const sidebarPath = path.join(root, "components", "sidebar.tsx");
	if (fs.existsSync(sidebarPath)) {
		const sidebarSource = fs.readFileSync(sidebarPath, "utf8");
		const mainWidth = /const SIDEBAR_AUTOCLOSE = (\d+)/.exec(mainSource)?.[1];
		const sidebarWidth = /const SIDEBAR_AUTOCLOSE = (\d+)/.exec(sidebarSource)?.[1];
		if (!mainWidth || !sidebarWidth || mainWidth !== sidebarWidth) {
			record(
				"parity",
				`SIDEBAR_AUTOCLOSE mismatch: electron/main.cjs=${mainWidth ?? "missing"} vs components/sidebar.tsx=${sidebarWidth ?? "missing"}`,
			);
		}
	}

	return {
		ok: issues.length === 0,
		issues,
		stats: {
			updaterDepsChecked: updaterDeps.length,
			ipcInvokeChannels: preloadChannels.invoke.size,
			ipcSendChannels: preloadChannels.send.size,
			ipcPushChannels: preloadChannels.on.size,
		},
	};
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

function httpGet(baseUrl, route, headers = {}) {
	const url = new URL(route, baseUrl);
	return new Promise((resolve) => {
		const request = http.request(
			{ host: url.hostname, port: url.port, path: url.pathname + url.search, method: "GET", headers },
			(response) => {
				response.resume();
				resolve({ status: response.statusCode ?? 0, location: response.headers.location ?? "" });
			},
		);
		request.on("error", () => resolve({ status: 0, location: "" }));
		request.setTimeout(10_000, () => {
			request.destroy();
			resolve({ status: 0, location: "" });
		});
		request.end();
	});
}

async function verifyDesktopColdBoot(root = ROOT, { buildFirst = false, useElectronRuntime = true } = {}) {
	const standalone = path.join(root, ".next", "standalone");
	const serverPath = path.join(standalone, "server.js");
	const nextBin = require.resolve("next/dist/bin/next");

	if (buildFirst || !fs.existsSync(serverPath)) {
		if (!buildFirst) {
			throw new Error(".next/standalone/server.js missing — run `bun run build` first or pass `--build`");
		}
		const buildResult = spawnSync(process.execPath, [nextBin, "build"], { cwd: root, stdio: "inherit" });
		if (buildResult.status !== 0) throw new Error(`next build failed with status ${buildResult.status}`);
	}

	const curateResult = spawnSync(process.execPath, [path.join(root, "scripts", "build-server.mjs")], {
		cwd: root,
		stdio: "inherit",
	});
	if (curateResult.status !== 0) throw new Error(`build-server.mjs failed with status ${curateResult.status}`);

	const { probeEnv, verifyProviderRuntimeAsync } = await import("./smoke-provider-runtime.mjs");
	const runtime = useElectronRuntime ? require("electron") : process.execPath;
	const providerPromise = verifyProviderRuntimeAsync(standalone, runtime);
	providerPromise.catch(() => {});

	const port = await freePort();
	const baseUrl = `http://127.0.0.1:${port}`;
	const home = fs.mkdtempSync(path.join(os.tmpdir(), "lanna-desktop-boot-"));
	const dataDir = path.join(home, "data");
	const authFile = path.join(home, "auth.json");
	fs.writeFileSync(authFile, "{}\n", "utf8");

	const logTail = [];
	let signalReady = null;
	const readySignal = new Promise((resolve) => {
		signalReady = resolve;
	});
	const child = spawn(runtime, [serverPath], {
		cwd: standalone,
		env: {
			...probeEnv(process.env, home),
			...(useElectronRuntime ? { ELECTRON_RUN_AS_NODE: "1" } : {}),
			NODE_ENV: "production",
			PORT: String(port),
			HOSTNAME: "127.0.0.1",
			LANNA_DATA_DIR: dataDir,
			LANNA_AUTH_FILE: authFile,
		},
		stdio: ["ignore", "pipe", "pipe"],
	});
	let exited = false;
	const keepLog = (chunk) => {
		const text = chunk.toString();
		if (/Ready in|Listening on/i.test(text) && signalReady) {
			signalReady();
			signalReady = null;
		}
		for (const line of text.split(/\r?\n/)) {
			if (line.trim()) logTail.push(line);
		}
		while (logTail.length > 60) logTail.shift();
	};
	child.stdout.on("data", keepLog);
	child.stderr.on("data", keepLog);
	child.on("exit", () => {
		exited = true;
		if (signalReady) {
			signalReady();
			signalReady = null;
		}
	});

	const bootStart = performance.now();
	const routeResults = [];
	try {
		const deadline = Date.now() + 30_000;
		let rootResponse = { status: 0, location: "" };
		while (Date.now() < deadline && !exited) {
			rootResponse = await httpGet(baseUrl, "/");
			if (rootResponse.status === 200 || (rootResponse.status === 307 && rootResponse.location.includes("/start"))) {
				break;
			}
			await Promise.race([readySignal, new Promise((resolve) => setTimeout(resolve, 25))]);
		}
		const bootMs = Math.round(performance.now() - bootStart);
		if (rootResponse.status !== 200 && rootResponse.status !== 307) {
			throw new Error(`packaged server failed to boot (status=${rootResponse.status}, exited=${exited})`);
		}

		const [checkedRoutes, foreignHost] = await Promise.all([
			Promise.all(
				CORE_BOOT_ROUTES.map(async (route) => {
					const response = await httpGet(baseUrl, route);
					return { route, status: response.status };
				}),
			),
			httpGet(baseUrl, "/api/settings", { host: "evil.example.com" }),
		]);
		for (const result of checkedRoutes) {
			routeResults.push(result);
			if (result.status !== 200 && result.status !== 307) {
				throw new Error(`GET ${result.route} returned ${result.status} (expected 200 or 307)`);
			}
		}

		if (foreignHost.status !== 401 && foreignHost.status !== 403) {
			throw new Error(`foreign Host header was not refused (status=${foreignHost.status})`);
		}

		if (fs.existsSync(path.join(standalone, "data"))) {
			throw new Error("packaged server wrote a data/ folder next to server.js instead of LANNA_DATA_DIR");
		}

		await providerPromise;

		return { bootMs, runtime: useElectronRuntime ? "electron" : "node", routeResults };
	} catch (error) {
		await providerPromise.catch(() => {});
		if (logTail.length > 0) {
			console.error("--- packaged server log tail ---");
			for (const line of logTail.slice(-30)) console.error(`  ${line}`);
		}
		throw error;
	} finally {
		if (!exited) {
			child.kill("SIGTERM");
			await new Promise((resolve) => {
				child.once("exit", resolve);
				setTimeout(() => {
					try {
						child.kill("SIGKILL");
					} catch {
						// Child already exited.
					}
					resolve();
				}, 3000);
			});
		}
		fs.rmSync(home, { recursive: true, force: true });
	}
}

async function main() {
	const args = process.argv.slice(2);
	const runBoot = args.includes("--boot") || args.includes("--build");
	const buildFirst = args.includes("--build");
	const useNode = args.includes("--node");
	const asJson = args.includes("--json");

	const staticReport = verifyDesktopStatic(ROOT);
	let bootReport = null;
	if (staticReport.ok && runBoot) {
		bootReport = await verifyDesktopColdBoot(ROOT, { buildFirst, useElectronRuntime: !useNode });
	}

	const summary = { ...staticReport, ...(bootReport ? { boot: bootReport } : {}) };
	if (asJson) {
		console.log(JSON.stringify(summary, null, 2));
	} else {
		if (!staticReport.ok) {
			console.error(`${staticReport.issues.length} desktop verification issue(s):`);
			for (const issue of staticReport.issues) {
				console.error(`  [${issue.area}] ${issue.message}`);
			}
		} else {
			console.log(
				`Desktop static verification passed (${staticReport.stats.updaterDepsChecked} updater deps, ` +
					`${staticReport.stats.ipcInvokeChannels} invoke / ${staticReport.stats.ipcSendChannels} send / ` +
					`${staticReport.stats.ipcPushChannels} push IPC channels, security guards ok).`,
			);
			if (bootReport) {
				console.log(
					`Desktop cold boot passed (${bootReport.runtime} runtime, ${bootReport.bootMs}ms, ${bootReport.routeResults.length} routes ok).`,
				);
			}
		}
	}

	process.exit(staticReport.ok ? 0 : 1);
}

function isDirectExecution() {
	if (!process.argv[1]) return false;
	try {
		return fs.realpathSync(fileURLToPath(import.meta.url)) === fs.realpathSync(path.resolve(process.argv[1]));
	} catch {
		return import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
	}
}

if (isDirectExecution()) {
	main().catch((error) => {
		console.error(error instanceof Error ? error.message : error);
		process.exit(1);
	});
}
