"use strict";

// On macOS, setting process.title in Electron's Node mode registers the process with Launch Services
// under the app's own bundle, which puts a second Lanna in the Dock. This keeps the title in memory only.
const { ELECTRON_RUN_AS_NODE, LANNA_DESKTOP_SERVER } = process.env;

if (process.platform === "darwin" && ELECTRON_RUN_AS_NODE === "1" && LANNA_DESKTOP_SERVER === "1") {
	const shown = { title: process.title };
	Object.defineProperty(process, "title", {
		configurable: true,
		enumerable: true,
		get: () => shown.title,
		set: (title) => {
			shown.title = String(title);
		},
	});
}
