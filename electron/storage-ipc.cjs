"use strict";

// Electron's session.clearCache empties the HTTP cache.
function registerStorageIPC(ipcMain, { session, trusted }) {
	const guard = (event) => {
		if (!trusted(event)) throw new Error("Untrusted desktop request.");
	};
	ipcMain.handle("lanna:storage:cache-size", (event) => {
		guard(event);
		return session.defaultSession.getCacheSize();
	});
	ipcMain.handle("lanna:storage:clear-cache", async (event) => {
		guard(event);
		await session.defaultSession.clearCache();
		return session.defaultSession.getCacheSize();
	});
}

module.exports = { registerStorageIPC };
