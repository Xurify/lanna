"use strict";

const { BrowserWindow, clipboard, Menu, session, shell } = require("electron");
const path = require("node:path");
const { attachContextMenu } = require("./context-menu.cjs");
const { trustedSender } = require("./desktop-api.cjs");
const { files, readJson, writeJson } = require("./files.cjs");
const { keyStep, nextZoom } = require("./zoom.cjs");

const SIDEBAR_AUTOCLOSE = 900;
const BARS = {
	day: { color: "#ffffff", symbolColor: "#16181b" },
	night: { color: "#101214", symbolColor: "#ecedee" },
};
const GRANTED = new Set(["media", "clipboard-sanitized-write", "notifications"]);
const OPENS_OUTSIDE = new Set(["https:", "http:", "mailto:"]);

const appWindows = new Set();

function originOf(address) {
	return URL.canParse(address) ? new URL(address).origin : null;
}

function openOutside(address) {
	if (URL.canParse(address) && OPENS_OUTSIDE.has(new URL(address).protocol)) void shell.openExternal(address);
}

function trusts(event, origin) {
	return appWindows.has(BrowserWindow.fromWebContents(event.sender)) && trustedSender(event, origin, BrowserWindow);
}

function grantPermissionsTo(origin) {
	// Electron grants every permission unless the app sets these handlers.
	// Notification.requestPermission() resolves as denied, with no prompt, without the notifications grant.
	session.defaultSession.setPermissionRequestHandler((_contents, permission, answer, { requestingUrl }) =>
		answer(GRANTED.has(permission) && originOf(requestingUrl) === origin),
	);
	session.defaultSession.setPermissionCheckHandler(
		(_contents, permission, asking) => GRANTED.has(permission) && asking === origin,
	);
}

function setZoom(win, factor) {
	win.webContents.setZoomFactor(factor);
	win.webContents.send("lanna:zoom", factor);
}

function stepZoom(win, step) {
	setZoom(win, nextZoom(win.webContents.getZoomFactor(), step));
}

function titleBar(bar) {
	// macOS centers each 12 px traffic light 6.75 px below trafficLightPosition.y, and Electron cannot move them later.
	if (process.platform === "darwin") return { titleBarStyle: "hiddenInset", trafficLightPosition: { x: 16, y: 22.5 } };
	// The overlay keeps its size when the page zooms; the page reads its area from env(titlebar-area-*).
	return { titleBarStyle: "hidden", titleBarOverlay: { ...bar }, autoHideMenuBar: true };
}

function openWindow(address) {
	const bar = readJson(files.theme())?.night === true ? BARS.night : BARS.day;
	const origin = originOf(address);
	const icon = files.devIcon();
	const win = new BrowserWindow({
		title: "Lanna",
		width: 1440,
		height: 900,
		minWidth: 640,
		minHeight: 600,
		// Shows during a resize until Chromium paints; Electron's own default is white.
		backgroundColor: bar.color,
		show: false,
		...(icon ? { icon } : {}),
		...titleBar(bar),
		webPreferences: {
			preload: path.join(__dirname, "preload.cjs"),
			contextIsolation: true,
			sandbox: true,
			nodeIntegration: false,
			backgroundThrottling: false,
		},
	});
	appWindows.add(win);
	win.once("closed", () => appWindows.delete(win));
	win.once("ready-to-show", () => win.show());

	win.webContents.on("will-navigate", (event, target) => {
		if (originOf(target) === origin) return;
		event.preventDefault();
		openOutside(target);
	});
	win.webContents.setWindowOpenHandler(({ url }) => {
		openOutside(url);
		return { action: "deny" };
	});
	win.webContents.on("did-finish-load", () => win.webContents.send("lanna:zoom", win.webContents.getZoomFactor()));
	win.webContents.on("before-input-event", (event, input) => {
		const step = keyStep(input);
		if (step === null) return;
		event.preventDefault();
		stepZoom(win, step);
	});
	attachContextMenu(win, () => origin, { Menu, clipboard, shell });

	void win.loadURL(address);
	return win;
}

function showSettings(win, section) {
	const open = () => win.webContents.send("lanna:open-settings", section);
	if (win.webContents.isLoadingMainFrame()) win.webContents.once("did-finish-load", open);
	else open();
}

function registerWindowIPC(ipcMain) {
	const windowOf = (event) => BrowserWindow.fromWebContents(event.sender);
	// The first paint can come before did-finish-load, so the page also asks for the zoom itself.
	ipcMain.handle("lanna:zoom:get", (event) => windowOf(event)?.webContents.getZoomFactor() ?? 1);
	ipcMain.on("lanna:theme", (event, night) => {
		const win = windowOf(event);
		if (!win) return;
		const bar = night === true ? BARS.night : BARS.day;
		writeJson(files.theme(), { night: night === true });
		win.setBackgroundColor(bar.color);
		if (process.platform !== "darwin") win.setTitleBarOverlay({ ...bar });
	});
	ipcMain.on("lanna:expand-window", (event) => {
		const win = windowOf(event);
		if (!win) return;
		const bounds = win.getBounds();
		if (bounds.width < SIDEBAR_AUTOCLOSE) win.setBounds({ ...bounds, width: SIDEBAR_AUTOCLOSE });
	});
}

module.exports = {
	appWindows,
	grantPermissionsTo,
	openWindow,
	registerWindowIPC,
	showSettings,
	stepZoom,
	trusts,
};
