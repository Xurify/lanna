"use strict";

// Electron 44's renderer window.queryLocalFonts resolves with an empty list even when the user allows it.

const { execFile } = require("node:child_process");

const COMMANDS = {
	win32: {
		file: "powershell.exe",
		args: [
			"-NoProfile",
			"-NonInteractive",
			"-Command",
			"[Console]::OutputEncoding=[Text.Encoding]::UTF8; Add-Type -AssemblyName System.Drawing; (New-Object System.Drawing.Text.InstalledFontCollection).Families | ForEach-Object { $_.Name }",
		],
	},
	darwin: {
		file: "osascript",
		args: [
			"-l",
			"JavaScript",
			"-e",
			'ObjC.import("AppKit"); ObjC.unwrap($.NSFontManager.sharedFontManager.availableFontFamilies).join("\\n")',
		],
	},
	linux: { file: "fc-list", args: [":", "family"] },
};

function parseFontList(stdout) {
	const names = new Set();
	for (const line of String(stdout).split(/\r?\n/)) {
		const family = line.split(",")[0].split(":")[0].trim();
		if (family && !/^[.@]/.test(family)) names.add(family);
	}
	return [...names].sort((a, b) => a.localeCompare(b));
}

let cached = null;
const activeChildren = new Set();

function listInstalledFonts({ platform = process.platform, run = execFile } = {}) {
	if (cached) return cached;
	const command = COMMANDS[platform] ?? COMMANDS.linux;
	const read = new Promise((resolve) => {
		let child = null;
		child = run(
			command.file,
			command.args,
			{ timeout: 15_000, maxBuffer: 8 * 1024 * 1024, windowsHide: true },
			(error, stdout) => {
				if (child) activeChildren.delete(child);
				resolve(error ? [] : parseFontList(stdout));
			},
		);
		if (child && typeof child.kill === "function") activeChildren.add(child);
	});
	cached = read;
	void read.then((families) => {
		if (families.length === 0 && cached === read) cached = null;
	});
	return cached;
}

function killPendingFontProcesses() {
	for (const child of [...activeChildren]) {
		activeChildren.delete(child);
		try {
			child.kill("SIGTERM");
		} catch {}
	}
}

function registerFontsIPC(ipcMain, { trusted }) {
	ipcMain.handle("lanna:fonts:list", (event) => {
		if (!trusted(event)) throw new Error("Untrusted desktop request.");
		return listInstalledFonts();
	});
	return { killPendingFontProcesses };
}

function resetFontCache() {
	killPendingFontProcesses();
	cached = null;
}

module.exports = { registerFontsIPC, listInstalledFonts, parseFontList, resetFontCache, killPendingFontProcesses };
