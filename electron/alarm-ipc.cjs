"use strict";

function registerAlarmIPC(ipcMain, { trusted, BrowserWindow, Notification, powerSaveBlocker, app, icon }) {
	let awakeBlockerId = null;
	let awakeMode = null;

	function releaseAwakeBlocker() {
		if (awakeBlockerId === null) return;
		try {
			if (powerSaveBlocker?.isStarted(awakeBlockerId)) {
				powerSaveBlocker.stop(awakeBlockerId);
			}
		} catch {
			/* powerSaveBlocker already stopped */
		}
		awakeBlockerId = null;
		awakeMode = null;
	}

	ipcMain.handle("lanna:alarm:ring", (event, payload) => {
		if (!trusted(event)) throw new Error("Untrusted desktop request.");
		const win = BrowserWindow.fromWebContents(event.sender);
		if (win) {
			if (win.isMinimized()) win.restore();
			win.show();
			win.focus();
			if (typeof win.flashFrame === "function") win.flashFrame(true);
		}
		if (app?.dock && typeof app.dock.bounce === "function") {
			app.dock.bounce("critical");
		}
		if (Notification?.isSupported?.()) {
			const { title = "Wake-up alarm", body = "Complete your drill to turn off the alarm." } = payload ?? {};
			const notification = new Notification({
				title: String(title),
				body: String(body),
				silent: true,
				...(icon ? { icon } : {}),
			});
			notification.on("click", () => {
				if (!win) return;
				if (win.isMinimized()) win.restore();
				win.show();
				win.focus();
			});
			notification.show();
		}
		return true;
	});

	ipcMain.handle("lanna:alarm:stop", (event) => {
		if (!trusted(event)) throw new Error("Untrusted desktop request.");
		const win = BrowserWindow.fromWebContents(event.sender);
		if (win && typeof win.flashFrame === "function") win.flashFrame(false);
		return true;
	});

	ipcMain.handle("lanna:alarm:keep-awake", (event, mode) => {
		if (!trusted(event)) throw new Error("Untrusted desktop request.");
		if (!powerSaveBlocker || typeof powerSaveBlocker.start !== "function") return false;
		const normalized = mode === "display" ? "prevent-display-sleep" : mode === "app" ? "prevent-app-suspension" : null;
		if (!normalized) {
			releaseAwakeBlocker();
			return false;
		}
		if (awakeMode === normalized && awakeBlockerId !== null && powerSaveBlocker.isStarted(awakeBlockerId)) {
			return true;
		}
		releaseAwakeBlocker();
		awakeBlockerId = powerSaveBlocker.start(normalized);
		awakeMode = normalized;
		return true;
	});

	return { releaseAwakeBlocker };
}

module.exports = { registerAlarmIPC };
