"use strict";

const { app, BrowserWindow, Menu } = require("electron");
const { appWindows, stepZoom } = require("./window.cjs");

const separator = { type: "separator" };
const roles = (...names) => names.map((role) => (role ? { role } : separator));

// Electron's own zoom roles tell the page nothing, so the title bar could not follow them.
function zoomItem(label, accelerator, step) {
	return {
		label,
		accelerator: `CommandOrControl+${accelerator}`,
		click: () => {
			const win = BrowserWindow.getFocusedWindow();
			if (appWindows.has(win)) stepZoom(win, step);
		},
	};
}

function installMenu({ checkForUpdates }) {
	Menu.setApplicationMenu(
		Menu.buildFromTemplate([
			{
				label: app.name,
				submenu: [
					{ role: "about" },
					{ label: "Check for Updates…", click: checkForUpdates },
					...roles(null, "hide", "hideOthers", null, "quit"),
				],
			},
			// On macOS, copy, paste and select all work in the page only when the menu holds these roles.
			{ label: "Edit", submenu: roles("undo", "redo", null, "cut", "copy", "paste", "selectAll") },
			{
				label: "View",
				submenu: [
					...roles("reload", "toggleDevTools", null),
					zoomItem("Actual Size", "0", "actual"),
					zoomItem("Zoom In", "Plus", "in"),
					zoomItem("Zoom Out", "-", "out"),
					...roles(null, "togglefullscreen"),
				],
			},
			{ role: "windowMenu" },
		]),
	);
}

module.exports = { installMenu };
