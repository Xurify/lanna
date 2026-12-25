"use strict";

// On macOS electron-updater needs a signed app, installs from the ZIP and swaps the bundle when the app relaunches.

const { app } = require("electron");
const { files, log, readJson } = require("./files.cjs");
const { appWindows } = require("./window.cjs");

const CHECK_EVERY_MS = 24 * 60 * 60 * 1000;

let updater = null;
let nextCheck = null;
let state = { status: "idle", version: null, revision: 0 };

function report(status, version) {
	if (state.status === "downloaded" && status !== "downloaded") return;
	state = { status, version: typeof version === "string" ? version : null, revision: state.revision + 1 };
	for (const win of appWindows) win.webContents.send("lanna:update-status", state);
}

function failed(error) {
	log(`update failed: ${error?.message ?? error}`);
	report("error");
}

async function lookForUpdate() {
	if (!updater) return;
	try {
		// A null result means electron-updater declined to look, for example in an unsupported package.
		if (!(await updater.checkForUpdates())) report("idle");
	} catch (error) {
		failed(error);
	}
}

function lookOnItsOwn() {
	if (readJson(files.settings())?.general?.autoUpdate === false) log("update check skipped: turned off in Settings");
	else void lookForUpdate();
}

function connect() {
	({ autoUpdater: updater } = require("electron-updater"));
	const testFeed = process.env.LANNA_UPDATE_FEED;
	if (testFeed) {
		log(`updates come from ${testFeed}`);
		updater.setFeedURL({ provider: "generic", url: testFeed });
	}
	updater.autoDownload = true;
	updater.autoInstallOnAppQuit = true;
	const note = (message) => log(`updater: ${message}`);
	updater.logger = { info: note, warn: note, error: note, debug: () => {} };
	updater.on("checking-for-update", () => report("checking"));
	updater.on("update-available", ({ version }) => report("downloading", version));
	updater.on("update-not-available", () => report("up-to-date"));
	updater.on("update-downloaded", ({ version }) => report("downloaded", version));
	updater.on("error", failed);
}

function startUpdates() {
	try {
		if (app.isPackaged) connect();
	} catch (error) {
		updater = null;
		log(`updates are off: ${error?.message ?? error}`);
	}
	if (!updater) {
		report("disabled");
		return;
	}
	lookOnItsOwn();
	nextCheck = setInterval(lookOnItsOwn, CHECK_EVERY_MS);
}

function stopUpdates() {
	clearInterval(nextCheck);
}

function registerUpdatesIPC(ipcMain, { trusted, beforeInstall }) {
	const guarded = (answer) => (event) => {
		if (!trusted(event)) throw new Error("Untrusted desktop request.");
		return answer();
	};
	ipcMain.handle(
		"lanna:update:get",
		guarded(() => state),
	);
	ipcMain.handle(
		"lanna:update:check",
		guarded(() => void lookForUpdate()),
	);
	ipcMain.on("lanna:update-install", (event) => {
		if (!updater || !trusted(event)) return;
		beforeInstall();
		updater.quitAndInstall();
	});
}

module.exports = { startUpdates, stopUpdates, lookForUpdate, registerUpdatesIPC };
