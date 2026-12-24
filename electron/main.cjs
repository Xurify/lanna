// ELECTRON_RUN_AS_NODE=1 runs the Electron binary as plain Node; the runAsNode fuse must stay enabled.
// Asar archives are read-only, and native .node modules cannot be loaded from inside one.
// A macOS app run from a downloaded copy is translocated, and translocated apps are read-only.

const {
	app,
	BrowserWindow,
	clipboard,
	dialog,
	Menu,
	ipcMain,
	nativeImage,
	Notification,
	powerSaveBlocker,
	session,
	shell,
} = require("electron");

function savedNight() {
	try {
		const raw = JSON.parse(
			require("node:fs").readFileSync(require("node:path").join(app.getPath("userData"), "theme.json"), "utf8"),
		);
		return raw.night === true;
	} catch {
		return false;
	}
}
function saveNight(night) {
	try {
		require("node:fs").writeFileSync(
			require("node:path").join(app.getPath("userData"), "theme.json"),
			JSON.stringify({ night }),
		);
	} catch {}
}

const CHROME = {
	day: { color: "#ffffff", symbolColor: "#16181b" },
	night: { color: "#101214", symbolColor: "#ecedee" },
};
const { desktopAPIHeaders, trustedSender } = require("./desktop-api.cjs");
const {
	ACTIVE_SLOT_FILE,
	readActiveSlot,
	resolveServerSelection,
	rollbackActiveSlot,
	serverRoot,
	writeSlotStatus,
} = require("./server-slot.cjs");
const { registerStorageIPC } = require("./storage-ipc.cjs");
const { registerFontsIPC } = require("./fonts-ipc.cjs");
const { createYouTube, registerYouTubeIPC } = require("./youtube.cjs");
const { registerNotificationsIPC } = require("./notifications-ipc.cjs");
const { registerAlarmIPC } = require("./alarm-ipc.cjs");
const { attachContextMenu } = require("./context-menu.cjs");
const { adoptFormerUserData } = require("./former-user-data.cjs");
const { randomBytes } = require("node:crypto");
const { spawn, spawnSync } = require("node:child_process");
const fs = require("node:fs");
const net = require("node:net");
const path = require("node:path");

const SIDEBAR_AUTOCLOSE = 900;

const PRODUCT_NAME = "Lanna";

// Packaged Electron derives app.name from package.json "name"; productName metadata does not reach app.name.
app.setName(PRODUCT_NAME);

// Modern Chromium uses the out-of-process AudioService utility to reach WASAPI and CoreAudio.
// It must stay enabled on Windows.
app.commandLine.appendSwitch("autoplay-policy", "no-user-gesture-required");

// An unpackaged Electron process runs the stock electron binary, so the taskbar or dock shows Electron's icon.
// Windows taskbar sizes take an .ico; other platforms take a .png.
const DEV_ICON = app.isPackaged
	? undefined
	: path.join(__dirname, "..", "build", process.platform === "win32" ? "icon.ico" : "icon.png");

// In a Windows toast, Electron draws an image only from a loaded image, not from a file path.
// The same file passed as a path draws nothing (measured with Electron 45 on Windows 11).
const TOAST_ICON_FILE = app.isPackaged
	? path.join(process.resourcesPath, "icon.png")
	: path.join(__dirname, "..", "build", "icon.png");

const AUTH_FILE = () => path.join(app.getPath("userData"), "auth.json");
const DATA_DIR = () => path.join(app.getPath("userData"), "data");

function serverEntry() {
	return resolveServerSelection(process.resourcesPath).entry;
}

if (process.env.LANNA_DEV_URL) {
	app.setPath("userData", `${app.getPath("userData")}-dev`);
}
app.setPath("userData", adoptFormerUserData(app.getPath("userData"), PRODUCT_NAME));

if (!app.requestSingleInstanceLock()) {
	app.quit();
} else {
	app.on("second-instance", () => {
		revealOrReopen({ BrowserWindow, reopen: reopenWindow });
	});
	main().catch(failStartup);
}

function failStartup(error) {
	log(`startup failed: ${error?.stack ?? error}`);
	dialog.showErrorBox(
		`${PRODUCT_NAME} could not start`,
		`${error?.message ?? error}\n\nDetails are in ${path.join(app.getPath("userData"), "logs", "main.log")}.`,
	);
	app.quit();
}

let serverProcess = null;
let serverKillTimer = null;
let serverKillPromise = null;
let updateCheckTimer = null;
let shuttingDown = false;
const cleanupHooks = [];
let desktopAPISecret = null;
let reopenWindow = null;
let slowServerStart = null;
let activeSlotGeneration = 0;
let activeSlotReloading = false;
let activeSlotReloadQueued = false;
let activeSlotWatcher = null;
const SLOW_START_LIMIT_MS = 5 * 60_000;
const trustedAppWindows = new Set();

process.on("uncaughtException", (err) => {
	try {
		log(`uncaught: ${err?.stack ?? err}`);
	} catch {}
});

const { choosePort, readPreferredPort } = require("./server-port.cjs");
const { waitUntilUp } = require("./server-ready.cjs");
const { revealOrReopen } = require("./window-reveal.cjs");

function freePort() {
	return new Promise((resolve, reject) => {
		const srv = net.createServer();
		srv.listen(0, "127.0.0.1", () => {
			const { port } = srv.address();
			srv.close(() => resolve(port));
		});
		srv.on("error", reject);
	});
}

const SERVER_PORT_FILE = () => path.join(app.getPath("userData"), "server-port.json");
const SETTINGS_FILE = () => path.join(DATA_DIR(), "settings.json");

function canBind(port) {
	return new Promise((resolve) => {
		const srv = net.createServer();
		srv.once("error", () => resolve(false));
		srv.listen(port, "127.0.0.1", () => srv.close(() => resolve(true)));
	});
}

function rememberedServerPort() {
	try {
		const saved = JSON.parse(fs.readFileSync(SERVER_PORT_FILE(), "utf8"));
		return Number.isInteger(saved.port) ? saved.port : null;
	} catch {
		return null;
	}
}

function rememberServerPort(port) {
	try {
		fs.mkdirSync(path.dirname(SERVER_PORT_FILE()), { recursive: true });
		fs.writeFileSync(SERVER_PORT_FILE(), `${JSON.stringify({ port })}\n`);
	} catch {}
}

function serverPort() {
	return choosePort({
		canBind,
		remember: rememberServerPort,
		remembered: rememberedServerPort(),
		preferred: readPreferredPort(SETTINGS_FILE()) ?? undefined,
		fallback: freePort,
	});
}

function log(line) {
	const stamp = new Date().toISOString();
	// A write to a pipe whose reader has closed fails with EPIPE in Node.
	try {
		console.log(`[lanna ${stamp}] ${line}`);
	} catch {}
	try {
		const dir = path.join(app.getPath("userData"), "logs");
		fs.mkdirSync(dir, { recursive: true });
		fs.appendFileSync(path.join(dir, "main.log"), `[${stamp}] ${line}\n`);
	} catch {}
}

function startServer(port, entry = serverEntry()) {
	return new Promise((resolve, _reject) => {
		const child = spawn(
			process.execPath,
			// On macOS, Next's native title setter otherwise registers this Node-mode process as a foreground app.
			process.platform === "darwin"
				? ["--require", path.join(process.resourcesPath, "server-title-guard.cjs"), entry]
				: [entry],
			{
				cwd: path.dirname(entry),
				env: {
					...process.env,
					ELECTRON_RUN_AS_NODE: "1",
					NODE_ENV: "production",
					PORT: String(port),
					HOSTNAME: "127.0.0.1" /* The Next standalone server listens on 0.0.0.0 unless HOSTNAME is set. */,
					LANNA_DATA_DIR: DATA_DIR(),
					LANNA_AUTH_FILE: AUTH_FILE(),
					LANNA_DESKTOP_SERVER: "1",
					LANNA_DESKTOP_API_SECRET: desktopAPISecret,
				},
				stdio: ["ignore", "pipe", "pipe", "ipc"],
			},
		);
		serverProcess = child;
		const fwd = (buf) =>
			buf
				.toString()
				.trimEnd()
				.split("\n")
				.forEach((l) => l && log(`server: ${l}`));
		child.stdout.on("data", fwd);
		child.stderr.on("data", fwd);
		child.on("exit", (code, signal) => {
			log(`server exited (code=${code} signal=${signal})`);
			clearServerKillTimer();
			if (serverProcess === child) serverProcess = null;
		});
		resolve(child);
	});
}

function clearServerKillTimer() {
	if (serverKillTimer !== null) {
		clearTimeout(serverKillTimer);
		serverKillTimer = null;
	}
}

function forceKillProcessTreeSync(pid) {
	if (!pid) return;
	if (process.platform === "win32") {
		try {
			spawnSync("taskkill", ["/PID", String(pid), "/T", "/F"], { stdio: "ignore", windowsHide: true });
		} catch {}
		return;
	}
	try {
		process.kill(pid, "SIGKILL");
	} catch {}
}

function runCleanupHooks() {
	if (updateCheckTimer !== null) {
		clearInterval(updateCheckTimer);
		updateCheckTimer = null;
	}
	for (const cleanup of cleanupHooks) {
		try {
			cleanup();
		} catch {}
	}
}

function killServer({ forceSync = false } = {}) {
	if (!serverProcess) return Promise.resolve();
	const child = serverProcess;
	const pid = child.pid;
	if (child.exitCode !== null || child.signalCode !== null) {
		clearServerKillTimer();
		serverProcess = null;
		return Promise.resolve();
	}
	if (forceSync) {
		clearServerKillTimer();
		serverProcess = null;
		serverKillPromise = null;
		try {
			child.kill("SIGKILL");
		} catch {}
		forceKillProcessTreeSync(pid);
		return Promise.resolve();
	}
	if (serverKillPromise) return serverKillPromise;

	serverKillPromise = new Promise((resolve) => {
		let settled = false;
		const finish = () => {
			if (settled) return;
			settled = true;
			clearServerKillTimer();
			if (serverProcess === child) serverProcess = null;
			serverKillPromise = null;
			resolve();
		};
		child.once("exit", finish);
		try {
			child.kill("SIGTERM");
		} catch {
			finish();
			return;
		}
		serverKillTimer = setTimeout(() => {
			serverKillTimer = null;
			try {
				child.kill("SIGKILL");
			} catch {}
			forceKillProcessTreeSync(pid);
			finish();
		}, 2500);
		serverKillTimer.unref?.();
	});
	return serverKillPromise;
}

async function killServerFast() {
	if (!serverProcess) return;
	const child = serverProcess;
	const pid = child.pid;
	if (child.exitCode !== null || child.signalCode !== null) {
		clearServerKillTimer();
		serverProcess = null;
		return;
	}
	clearServerKillTimer();
	serverProcess = null;
	serverKillPromise = null;
	await new Promise((resolve) => {
		let settled = false;
		const done = () => {
			if (settled) return;
			settled = true;
			clearTimeout(timer);
			resolve();
		};
		child.once("exit", done);
		try {
			child.kill("SIGKILL");
		} catch {
			done();
			return;
		}
		const timer = setTimeout(() => {
			if (child.exitCode === null && child.signalCode === null) forceKillProcessTreeSync(pid);
			done();
		}, 200);
		timer.unref?.();
	});
}

async function applyActiveSlotReload(url) {
	if (shuttingDown) return;
	const meta = readActiveSlot(process.resourcesPath);
	if (!meta || meta.generation <= activeSlotGeneration) return;
	if (activeSlotReloading) {
		activeSlotReloadQueued = true;
		return;
	}
	activeSlotReloading = true;
	const startedAt = performance.now();
	const port = Number(new URL(url).port);
	const requestedGeneration = meta.generation;
	try {
		const target = resolveServerSelection(process.resourcesPath);
		log(`reloading server slot ${target.slot} (gen=${requestedGeneration}): ${target.entry}`);
		const killStartedAt = performance.now();
		await killServerFast();
		const killMs = Math.round(performance.now() - killStartedAt);
		const spawnStartedAt = performance.now();
		await startServer(port, target.entry);
		await waitUntilUp(url, { child: serverProcess, timeoutMs: 20_000 });
		const bootMs = Math.round(performance.now() - spawnStartedAt);
		activeSlotGeneration = requestedGeneration;
		writeSlotStatus(process.resourcesPath, {
			generation: requestedGeneration,
			slot: target.slot,
			buildId: target.buildId,
			port,
			ok: true,
			appPid: process.pid,
			pid: serverProcess?.pid ?? null,
			killMs,
			bootMs,
			totalMs: Math.round(performance.now() - startedAt),
			at: new Date().toISOString(),
		});
		log(`server slot ${target.slot} up (gen=${requestedGeneration}, kill=${killMs}ms, boot=${bootMs}ms): ${url}`);
		for (const win of BrowserWindow.getAllWindows()) {
			if (!win.isDestroyed()) void win.loadURL(url);
		}
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		log(`server slot ${meta.slot} failed (gen=${requestedGeneration}): ${message}; rolling back`);
		const rolledBack = rollbackActiveSlot(process.resourcesPath, meta);
		activeSlotGeneration = rolledBack.generation;
		await killServerFast();
		const fallbackSelection = resolveServerSelection(process.resourcesPath);
		try {
			await startServer(port, fallbackSelection.entry);
			await waitUntilUp(url, { child: serverProcess, timeoutMs: 20_000 });
			log(`rolled back to slot ${fallbackSelection.slot}: ${url}`);
			for (const win of BrowserWindow.getAllWindows()) {
				if (!win.isDestroyed()) void win.loadURL(url);
			}
		} catch (rollbackError) {
			log(`rollback to ${fallbackSelection.slot} failed: ${rollbackError?.message ?? rollbackError}`);
		}
		writeSlotStatus(process.resourcesPath, {
			generation: requestedGeneration,
			slot: meta.slot,
			port,
			ok: false,
			appPid: process.pid,
			rolledBackTo: fallbackSelection.slot,
			error: message,
			at: new Date().toISOString(),
		});
	} finally {
		activeSlotReloading = false;
		if (activeSlotReloadQueued) {
			activeSlotReloadQueued = false;
			void applyActiveSlotReload(url);
		}
	}
}

function watchActiveSlot(url) {
	if (!app.isPackaged || process.env.LANNA_DEV_URL) return;
	const root = serverRoot(process.resourcesPath);
	if (!fs.existsSync(root)) return;
	let debounceTimer = null;
	try {
		activeSlotWatcher = fs.watch(root, (_eventType, filename) => {
			if (filename && String(filename) !== ACTIVE_SLOT_FILE) return;
			if (debounceTimer) clearTimeout(debounceTimer);
			debounceTimer = setTimeout(() => {
				debounceTimer = null;
				void applyActiveSlotReload(url);
			}, 5);
			debounceTimer.unref?.();
		});
		activeSlotWatcher.unref?.();
		cleanupHooks.push(() => {
			if (debounceTimer) clearTimeout(debounceTimer);
			activeSlotWatcher?.close();
			activeSlotWatcher = null;
		});
	} catch (error) {
		log(`slot watcher disabled: ${error?.message ?? error}`);
	}
}

// Electron approves permission requests automatically by default.
function createWindow(url) {
	const win = new BrowserWindow({
		width: 1440,
		height: 900,
		title: PRODUCT_NAME,
		...(DEV_ICON ? { icon: DEV_ICON } : {}),
		// macOS centers each 12 px traffic-light circle at y+6.75 from the trafficLightPosition y.
		...(process.platform === "darwin"
			? { titleBarStyle: "hiddenInset", trafficLightPosition: { x: 16, y: 22.5 } }
			: {
					titleBarStyle: "hidden",
					// Electron's titleBarOverlay is zoom-invariant: its size does not scale with the page zoom factor.
					// The window controls area is exposed to CSS as env(titlebar-area-*).
					titleBarOverlay: { ...(savedNight() ? CHROME.night : CHROME.day) },
					// Electron's autoHideMenuBar hides the menu bar unless Alt is pressed.
					autoHideMenuBar: true,
				}),
		webPreferences: {
			contextIsolation: true,
			sandbox: true,
			nodeIntegration: false,
			backgroundThrottling: false,
			preload: path.join(__dirname, "preload.cjs"),
		},
		// During a live resize the native window background shows until Chromium paints; Electron's default is white.
		// show: false with ready-to-show waits for the first paint of the page.
		backgroundColor: (savedNight() ? CHROME.night : CHROME.day).color,
		show: false,
		minWidth: 640,
		minHeight: 600,
	});

	trustedAppWindows.add(win);
	win.once("closed", () => trustedAppWindows.delete(win));
	const allowedOrigin = () => new URL(url).origin;
	// Electron's default permission handler approves every request; this handler denies all but the listed ones.
	// Chromium rejects navigator.clipboard.writeText unless clipboard-sanitized-write is granted.
	// Without the notifications grant, Chromium resolves Notification.requestPermission() as denied, with no prompt.
	const allowedPermissions = new Set(["media", "clipboard-sanitized-write", "local-fonts", "notifications"]);
	const fromOwnOrigin = (origin, permission) => origin === allowedOrigin() && allowedPermissions.has(permission);
	session.defaultSession.setPermissionRequestHandler((_wc, permission, callback, details) => {
		const requestOrigin = details.requestingUrl ? new URL(details.requestingUrl).origin : null;
		callback(fromOwnOrigin(requestOrigin, permission));
	});
	session.defaultSession.setPermissionCheckHandler((_wc, permission, origin) => {
		return fromOwnOrigin(origin, permission);
	});

	win.webContents.on("will-navigate", (event, target) => {
		if (new URL(target).origin !== allowedOrigin()) {
			event.preventDefault();
			void shell.openExternal(target);
		}
	});
	win.webContents.setWindowOpenHandler(({ url: target }) => {
		void shell.openExternal(target);
		return { action: "deny" };
	});
	attachContextMenu(win, allowedOrigin, { Menu, clipboard, shell });

	void win.loadURL(url);
	// Keys claimed by a menu accelerator never reach webContents before-input-event.
	win.webContents.on("did-finish-load", () => {
		win.webContents.send("lanna:zoom", win.webContents.getZoomFactor());
	});
	win.webContents.on("before-input-event", (event, input) => {
		if (input.type !== "keyDown" || !(input.meta || input.control)) return;
		if (input.key === "=" || input.key === "+") zoomStep(win, +1);
		else if (input.key === "-") zoomStep(win, -1);
		else if (input.key === "0") applyZoom(win, 1);
		else return;
		event.preventDefault();
	});

	win.once("ready-to-show", () => win.show());
	return win;
}

// Electron's stock zoomIn and zoomOut roles change zoomLevel without any event to the page.
// Electron 44 has no runtime setter for trafficLightPosition; it is set only as a BrowserWindow option.
const ZOOM_LADDER = [0.75, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2];

// electron-updater on macOS needs a signed app and updates ride the zip target (Squirrel.Mac).
// Blockmaps give differential downloads; a deb install can request administrator permission.
// Squirrel.Mac stages the download and swaps the app bundle when the app relaunches.
const UPDATE_CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000;
let autoUpdater = null;
let updateState = { status: "idle", version: null, revision: 0 };

function reportUpdateStatus(status, version = null) {
	try {
		if (updateState.status === "downloaded" && status !== "downloaded") return;
		updateState = { status, version: typeof version === "string" ? version : null, revision: updateState.revision + 1 };
		for (const win of BrowserWindow.getAllWindows()) {
			try {
				win.webContents.send("lanna:update-status", updateState);
			} catch {}
		}
	} catch {}
}

function automaticUpdatesEnabled() {
	try {
		const settings = JSON.parse(fs.readFileSync(path.join(DATA_DIR(), "settings.json"), "utf8"));
		return settings?.general?.autoUpdate !== false;
	} catch {
		return true;
	}
}

function checkForUpdates({ manual = false } = {}) {
	if (!autoUpdater) return;
	if (!manual && !automaticUpdatesEnabled()) {
		log("auto-update: automatic check skipped (turned off in Settings)");
		return;
	}
	autoUpdater
		.checkForUpdates()
		.then((result) => {
			// electron-updater's checkForUpdates resolves with null when it declines to check, e.g. an unsupported package.
			if (!result) reportUpdateStatus("idle");
		})
		.catch((err) => {
			log(`update check failed: ${err?.message ?? err}`);
			reportUpdateStatus("error");
		});
}

function installUpdateNow() {
	runCleanupHooks();
	try {
		void killServer({ forceSync: true });
	} catch {}
	autoUpdater?.quitAndInstall();
}

function setupAutoUpdater() {
	if (!app.isPackaged) {
		log("auto-update: dev build — updater disabled");
		reportUpdateStatus("disabled");
		return;
	}
	try {
		autoUpdater = require("electron-updater").autoUpdater;
	} catch (err) {
		log(`auto-update: electron-updater unavailable (${err?.message ?? err}) — updates disabled`);
		reportUpdateStatus("disabled");
		return;
	}
	const feed = process.env.LANNA_UPDATE_FEED;
	if (feed) {
		autoUpdater.setFeedURL({ provider: "generic", url: feed });
		log(`auto-update: LANNA_UPDATE_FEED override → ${feed}`);
	}
	autoUpdater.autoDownload = true;
	autoUpdater.autoInstallOnAppQuit = true;
	autoUpdater.logger = {
		info: (m) => log(`updater: ${m}`),
		warn: (m) => log(`updater warn: ${m}`),
		debug: (_m) => {},
		error: (m) => log(`updater error: ${m}`),
	};
	autoUpdater.on("checking-for-update", () => reportUpdateStatus("checking"));
	autoUpdater.on("update-available", (info) => reportUpdateStatus("downloading", info?.version));
	autoUpdater.on("update-not-available", () => reportUpdateStatus("up-to-date"));
	autoUpdater.on("update-downloaded", (info) => {
		log(`update downloaded: ${info?.version} — banner shown`);
		reportUpdateStatus("downloaded", info?.version);
	});
	autoUpdater.on("error", (err) => {
		log(`updater error: ${err?.message ?? err}`);
		reportUpdateStatus("error");
	});
}

function checkForUpdatesFromMenu() {
	try {
		const win = BrowserWindow.getAllWindows()[0] ?? reopenWindow?.();
		if (win) {
			if (win.isMinimized()) win.restore();
			win.focus();
			const openSettings = () => {
				try {
					win.webContents.send("lanna:open-settings", "general");
				} catch {}
			};
			if (win.webContents.isLoadingMainFrame()) win.webContents.once("did-finish-load", openSettings);
			else openSettings();
		}
	} catch {}
	checkForUpdates({ manual: true });
}

function zoomStep(win, dir) {
	const current = win.webContents.getZoomFactor();
	const next =
		dir > 0
			? (ZOOM_LADDER.find((f) => f > current + 0.001) ?? ZOOM_LADDER[ZOOM_LADDER.length - 1])
			: ([...ZOOM_LADDER].reverse().find((f) => f < current - 0.001) ?? ZOOM_LADDER[0]);
	applyZoom(win, next);
}

function applyZoom(win, factor) {
	factor = Math.min(2, Math.max(0.75, factor));
	win.webContents.setZoomFactor(factor);
	win.webContents.send("lanna:zoom", factor);
}

// macOS needs an application menu with the Edit roles.
// Without it, Cmd+C, Cmd+V and Cmd+A do nothing in the renderer.
function installMenu() {
	const template = [
		{
			label: app.name,
			submenu: [
				{ role: "about" },
				{ label: "Check for Updates…", click: () => checkForUpdatesFromMenu() },
				{ type: "separator" },
				{ role: "hide" },
				{ role: "hideOthers" },
				{ type: "separator" },
				{ role: "quit" },
			],
		},
		{
			label: "Edit",
			submenu: [
				{ role: "undo" },
				{ role: "redo" },
				{ type: "separator" },
				{ role: "cut" },
				{ role: "copy" },
				{ role: "paste" },
				{ role: "selectAll" },
			],
		},
		{
			label: "View",
			submenu: [
				{ role: "reload" },
				{ role: "toggleDevTools" },
				{ type: "separator" },
				// Electron's zoomIn and zoomOut roles change zoomLevel without any event to the page.
				{
					label: "Actual Size",
					accelerator: "CommandOrControl+0",
					click: () => applyZoom(BrowserWindow.getAllWindows()[0], 1),
				},
				{
					label: "Zoom In",
					accelerator: "CommandOrControl+Plus",
					click: () => zoomStep(BrowserWindow.getAllWindows()[0], +1),
				},
				{
					label: "Zoom Out",
					accelerator: "CommandOrControl+-",
					click: () => zoomStep(BrowserWindow.getAllWindows()[0], -1),
				},
				{ type: "separator" },
				{ role: "togglefullscreen" },
			],
		},
		{ role: "windowMenu" },
	];
	Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

async function main() {
	app.on("window-all-closed", () => {
		// macOS convention: the app stays resident, reactivated from the Dock.
		if (process.platform !== "darwin") app.quit();
	});

	app.on("before-quit", (event) => {
		runCleanupHooks();
		if (!serverProcess || shuttingDown) return;
		shuttingDown = true;
		event.preventDefault();
		void killServer().finally(() => app.quit());
	});
	app.on("will-quit", () => {
		runCleanupHooks();
		void killServer({ forceSync: true });
	});
	process.on("exit", () => {
		runCleanupHooks();
		void killServer({ forceSync: true });
	});
	for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) {
		process.on(signal, () => {
			runCleanupHooks();
			if (shuttingDown) {
				void killServer({ forceSync: true });
				process.exit(0);
			}
			shuttingDown = true;
			void killServer().finally(() => app.quit());
		});
	}

	await app.whenReady();
	if (DEV_ICON && process.platform === "darwin") app.dock?.setIcon(DEV_ICON);

	// Embedded YouTube refuses playback when the user agent names Electron or the app.
	app.userAgentFallback = app.userAgentFallback.replace(/ (Lanna|lanna|Electron)\/\S+/g, "");

	const devUrl = process.env.LANNA_DEV_URL;
	const url = devUrl ?? `http://127.0.0.1:${await serverPort()}`;
	if (!devUrl) {
		desktopAPISecret = randomBytes(32).toString("hex");
		const ownedOrigin = new URL(url).origin;
		const port = Number(new URL(url).port);
		session.defaultSession.webRequest.onBeforeSendHeaders({ urls: ["<all_urls>"] }, (details, callback) => {
			callback({ requestHeaders: desktopAPIHeaders(details, ownedOrigin, desktopAPISecret, [...trustedAppWindows]) });
		});
		const selection = resolveServerSelection(process.resourcesPath);
		activeSlotGeneration = selection.generation;
		log(`starting server (slot=${selection.slot} gen=${selection.generation}): ${selection.entry}`);
		log(
			`data dir: ${DATA_DIR()}${fs.existsSync(AUTH_FILE()) ? " · auth.json: present" : " · auth.json: ABSENT (no BYOK keys yet)"}`,
		);
		await startServer(port, selection.entry);
		try {
			await waitUntilUp(url, { child: serverProcess });
			writeSlotStatus(process.resourcesPath, {
				generation: selection.generation,
				slot: selection.slot,
				buildId: selection.buildId,
				port,
				ok: true,
				appPid: process.pid,
				pid: serverProcess?.pid ?? null,
				at: new Date().toISOString(),
			});
			log(`server up: ${url}`);
		} catch (error) {
			if (error?.code !== "SERVER_SLOW") throw error;
			log(`${error.message}; opening the window while the server finishes starting`);
			slowServerStart = waitUntilUp(url, { child: serverProcess, timeoutMs: SLOW_START_LIMIT_MS });
		}
		watchActiveSlot(url);
	} else {
		log(`dev mode: ${devUrl}`);
	}

	installMenu();

	setupAutoUpdater();
	ipcMain.on("lanna:update-install", () => installUpdateNow());
	ipcMain.handle("lanna:update:get", (event) => {
		if (
			!trustedAppWindows.has(BrowserWindow.fromWebContents(event.sender)) ||
			!trustedSender(event, new URL(url).origin, BrowserWindow)
		)
			throw new Error("Untrusted desktop request.");
		return updateState;
	});
	ipcMain.handle("lanna:update:check", (event) => {
		if (
			!trustedAppWindows.has(BrowserWindow.fromWebContents(event.sender)) ||
			!trustedSender(event, new URL(url).origin, BrowserWindow)
		)
			throw new Error("Untrusted desktop request.");
		checkForUpdates({ manual: true });
	});

	registerStorageIPC(ipcMain, {
		session,
		trusted: (event) =>
			trustedAppWindows.has(BrowserWindow.fromWebContents(event.sender)) &&
			trustedSender(event, new URL(url).origin, BrowserWindow),
	});

	// Electron 44's renderer queryLocalFonts resolves with an empty list even when permission is granted.
	const fontsIPC = registerFontsIPC(ipcMain, {
		trusted: (event) =>
			trustedAppWindows.has(BrowserWindow.fromWebContents(event.sender)) &&
			trustedSender(event, new URL(url).origin, BrowserWindow),
	});
	if (fontsIPC?.killPendingFontProcesses) cleanupHooks.push(fontsIPC.killPendingFontProcesses);

	registerYouTubeIPC(ipcMain, {
		trusted: (event) =>
			trustedAppWindows.has(BrowserWindow.fromWebContents(event.sender)) &&
			trustedSender(event, new URL(url).origin, BrowserWindow),
		youtube: createYouTube({ session, BrowserWindow, userAgent: app.userAgentFallback }),
		BrowserWindow,
	});

	registerNotificationsIPC(ipcMain, {
		trusted: (event) =>
			trustedAppWindows.has(BrowserWindow.fromWebContents(event.sender)) &&
			trustedSender(event, new URL(url).origin, BrowserWindow),
		BrowserWindow,
		Notification,
		icon: nativeImage.createFromPath(TOAST_ICON_FILE),
	});
	const alarmIPC = registerAlarmIPC(ipcMain, {
		trusted: (event) =>
			trustedAppWindows.has(BrowserWindow.fromWebContents(event.sender)) &&
			trustedSender(event, new URL(url).origin, BrowserWindow),
		BrowserWindow,
		Notification,
		powerSaveBlocker,
		app,
		icon: nativeImage.createFromPath(TOAST_ICON_FILE),
	});
	cleanupHooks.push(alarmIPC.releaseAwakeBlocker);

	// A renderer's first paint can run before did-finish-load, so it asks for the zoom factor itself.
	ipcMain.handle(
		"lanna:zoom:get",
		(event) => BrowserWindow.fromWebContents(event.sender)?.webContents.getZoomFactor() ?? 1,
	);
	ipcMain.on("lanna:theme", (event, night) => {
		const win = BrowserWindow.fromWebContents(event.sender);
		if (!win) return;
		const c = night === true ? CHROME.night : CHROME.day;
		saveNight(night === true);
		win.setBackgroundColor(c.color);
		// titleBarOverlay exists only on Windows and Linux; macOS has no overlay to recolor.
		if (process.platform !== "darwin") win.setTitleBarOverlay?.({ ...c });
	});
	ipcMain.on("lanna:expand-window", (event) => {
		const win = BrowserWindow.fromWebContents(event.sender);
		if (!win) return;
		const { x, y, width, height } = win.getBounds();
		const target = SIDEBAR_AUTOCLOSE;
		if (width < target) win.setBounds({ x, y, width: target, height });
	});
	reopenWindow = () => {
		return createWindow(url);
	};
	app.on("activate", () => {
		if (BrowserWindow.getAllWindows().length === 0) reopenWindow();
	});
	createWindow(url);
	log(`window open: ${url}`);
	slowServerStart?.then(
		() => {
			log(`server up: ${url}`);
			for (const win of BrowserWindow.getAllWindows()) win.webContents.reload();
		},
		(error) => failStartup(error),
	);
	if (autoUpdater) {
		checkForUpdates();
		updateCheckTimer = setInterval(() => checkForUpdates(), UPDATE_CHECK_INTERVAL_MS);
		updateCheckTimer.unref?.();
	}
}
