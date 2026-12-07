"use strict";

// In a renderer, Chromium reports Notification.permission as denied even after the notifications grant.
// Electron's main-process Notification shows the OS notification (measured with Electron 45 on Windows).
function registerNotificationsIPC(ipcMain, { trusted, BrowserWindow, Notification, icon }) {
	ipcMain.handle("lanna:notify", (event, payload) => {
		if (!trusted(event)) throw new Error("Untrusted desktop request.");
		if (!Notification.isSupported()) return false;
		const { id = "", title = "", body = "" } = payload ?? {};
		const notification = new Notification({
			title: String(title),
			body: String(body),
			silent: true,
			...(icon ? { icon } : {}),
		});
		notification.on("click", () => {
			const win = BrowserWindow.fromWebContents(event.sender);
			if (!win) return;
			if (win.isMinimized()) win.restore();
			win.show();
			win.focus();
			event.sender.send("lanna:notification-open", String(id));
		});
		notification.show();
		return true;
	});
}

module.exports = { registerNotificationsIPC };
