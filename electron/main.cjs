"use strict";

// The window, and the Lanna server it shows. The server runs in this same binary as plain Node
// (ELECTRON_RUN_AS_NODE), so the runAsNode fuse stays on, and it ships outside the asar archive:
// a native .node module cannot load from inside one.

const {
	app,
	BrowserWindow,
	dialog,
	ipcMain,
	nativeImage,
	Notification,
	powerSaveBlocker,
	session,
} = require("electron");
const { randomBytes } = require("node:crypto");
const { registerAlarmIPC } = require("./alarm-ipc.cjs");
const { desktopAPIHeaders } = require("./desktop-api.cjs");
const { files, log } = require("./files.cjs");
const { adoptFormerUserData } = require("./former-user-data.cjs");
const { installMenu } = require("./menu.cjs");
const { registerNotificationsIPC } = require("./notifications-ipc.cjs");
const { pickPort, serverIsRunning, startServer, stopServer, stopServerNow } = require("./server.cjs");
const { waitUntilUp } = require("./server-ready.cjs");
const { registerStorageIPC } = require("./storage-ipc.cjs");
const { lookForUpdate, registerUpdatesIPC, startUpdates, stopUpdates } = require("./updates.cjs");
const { appWindows, grantPermissionsTo, openWindow, registerWindowIPC, showSettings, trusts } = require("./window.cjs");
const { revealOrReopen } = require("./window-reveal.cjs");
const { createYouTube, registerYouTubeIPC } = require("./youtube.cjs");

const PRODUCT_NAME = "Lanna";
const SLOW_START_LIMIT_MS = 5 * 60_000;

// Electron names a packaged app after the "name" in package.json, not after productName.
app.setName(PRODUCT_NAME);
app.commandLine.appendSwitch("autoplay-policy", "no-user-gesture-required");
if (process.env.LANNA_DEV_URL) app.setPath("userData", `${app.getPath("userData")}-dev`);
app.setPath("userData", adoptFormerUserData(app.getPath("userData"), PRODUCT_NAME));

let reopen = null;
let quitting = false;
let letTheComputerSleep = () => {};

process.on("uncaughtException", (error) => log(`uncaught: ${error?.stack ?? error}`));

if (app.requestSingleInstanceLock()) {
	app.on("second-instance", () => revealOrReopen({ BrowserWindow, reopen }));
	start().catch(giveUp);
} else {
	app.quit();
}

function giveUp(error) {
	log(`startup failed: ${error?.stack ?? error}`);
	dialog.showErrorBox(
		`${PRODUCT_NAME} could not start`,
		`${error?.message ?? error}\n\nDetails are in ${files.log()}.`,
	);
	app.quit();
}

function putThingsAway() {
	stopUpdates();
	letTheComputerSleep();
}

function quitAfterTheServer() {
	quitting = true;
	void stopServer().finally(() => app.quit());
}

function closeDownWell() {
	app.on("window-all-closed", () => {
		if (process.platform !== "darwin") app.quit();
	});
	app.on("before-quit", (event) => {
		putThingsAway();
		if (quitting || !serverIsRunning()) return;
		event.preventDefault();
		quitAfterTheServer();
	});
	app.on("will-quit", stopServerNow);
	process.on("exit", stopServerNow);
	for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"])
		process.on(signal, () => {
			putThingsAway();
			if (quitting) process.exit(0);
			quitAfterTheServer();
		});
}

async function startOwnServer() {
	const address = `http://127.0.0.1:${await pickPort()}`;
	const { origin, port } = new URL(address);
	const apiSecret = randomBytes(32).toString("hex");
	session.defaultSession.webRequest.onBeforeSendHeaders({ urls: ["<all_urls>"] }, (details, answer) =>
		answer({ requestHeaders: desktopAPIHeaders(details, origin, apiSecret, [...appWindows]) }),
	);
	const child = startServer(port, apiSecret);
	try {
		await waitUntilUp(address, { child });
		return { address };
	} catch (error) {
		if (error?.code !== "SERVER_SLOW") throw error;
		log(`${error.message}; opening the window while the server finishes starting`);
		return { address, stillStarting: waitUntilUp(address, { child, timeoutMs: SLOW_START_LIMIT_MS }) };
	}
}

function answerThePage(origin) {
	const trusted = (event) => trusts(event, origin);
	const icon = nativeImage.createFromPath(files.toastIcon());
	registerWindowIPC(ipcMain);
	registerStorageIPC(ipcMain, { session, trusted });
	registerNotificationsIPC(ipcMain, { trusted, BrowserWindow, Notification, icon });
	registerYouTubeIPC(ipcMain, {
		trusted,
		BrowserWindow,
		youtube: createYouTube({ session, BrowserWindow, userAgent: app.userAgentFallback }),
	});
	registerUpdatesIPC(ipcMain, {
		trusted,
		beforeInstall: () => {
			putThingsAway();
			stopServerNow();
		},
	});
	const alarm = registerAlarmIPC(ipcMain, { trusted, BrowserWindow, Notification, powerSaveBlocker, app, icon });
	letTheComputerSleep = alarm.releaseAwakeBlocker;
}

async function start() {
	closeDownWell();
	await app.whenReady();
	if (files.devIcon()) app.dock?.setIcon(files.devIcon());
	// An embedded YouTube player refuses to play when the user agent names Electron or the app.
	app.userAgentFallback = app.userAgentFallback.replace(/ (Lanna|lanna|Electron)\/\S+/g, "");

	const devAddress = process.env.LANNA_DEV_URL;
	const { address, stillStarting } = devAddress ? { address: devAddress } : await startOwnServer();
	const { origin } = new URL(address);
	grantPermissionsTo(origin);
	answerThePage(origin);
	installMenu({
		checkForUpdates: () => {
			showSettings(revealOrReopen({ BrowserWindow, reopen }), "general");
			void lookForUpdate();
		},
	});

	reopen = () => openWindow(address);
	app.on("activate", () => {
		if (BrowserWindow.getAllWindows().length === 0) reopen();
	});
	reopen();
	log(`window open: ${address}`);
	startUpdates();
	stillStarting?.then(() => {
		for (const win of appWindows) win.webContents.reload();
	}, giveUp);
}
