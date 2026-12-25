import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
const yaml = require("js-yaml");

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

	const mainSource = electronFiles.join("\n");
	for (const requiredFlag of [
		"contextIsolation: true",
		"sandbox: true",
		"nodeIntegration: false",
		'HOSTNAME: "127.0.0.1"',
	]) {
		if (!mainSource.includes(requiredFlag)) {
			record("security", `electron/ is missing required guard: ${requiredFlag}`);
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
				`SIDEBAR_AUTOCLOSE mismatch: electron/window.cjs=${mainWidth ?? "missing"} vs components/sidebar.tsx=${sidebarWidth ?? "missing"}`,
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

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
	const { issues, stats } = verifyDesktopStatic(ROOT);
	for (const { area, message } of issues) console.error(`[${area}] ${message}`);
	if (issues.length > 0) process.exitCode = 1;
	else
		console.log(
			`The desktop shell fits together: ${stats.updaterDepsChecked} updater packages shipped, ` +
				`${stats.ipcInvokeChannels + stats.ipcSendChannels + stats.ipcPushChannels} channels answered on both sides.`,
		);
}
