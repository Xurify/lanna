"use strict";

// In a renderer, Chromium reports Notification.permission as denied even after the notifications grant.
// Electron's main-process Notification shows the OS notification (measured with Electron 45 on Windows).
function registerNotificationsIPC(ipcMain, { trusted, BrowserWindow, Notification, icon }) {
	const active = new Map();
	ipcMain.handle("lanna:notifications:dismiss-hidden", (event, hidden) => {
		if (!trusted(event)) throw new Error("Untrusted desktop request.");
		if (!Array.isArray(hidden)) return;
		for (const [notification, entry] of active) {
			if (entry.sender === event.sender && hidden.includes(entry.languageId)) {
				active.delete(notification);
				notification.close();
			}
		}
	});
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
		active.set(notification, { sender: event.sender, languageId: payload?.languageId });
		notification.on("close", () => active.delete(notification));
		notification.on("click", () => {
			if (!active.delete(notification)) return;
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
