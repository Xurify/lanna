"use strict";

const { app } = require("electron");
const fs = require("node:fs");
const path = require("node:path");

const inUserData = (...names) => path.join(app.getPath("userData"), ...names);
const inBuild = (name) => path.join(__dirname, "..", "build", name);

const files = {
	data: () => inUserData("data"),
	keys: () => inUserData("auth.json"),
	settings: () => inUserData("data", "settings.json"),
	theme: () => inUserData("theme.json"),
	port: () => inUserData("server-port.json"),
	log: () => inUserData("logs", "main.log"),
	// Windows draws the taskbar icon from an .ico. A packaged app carries its icon in the executable.
	devIcon: () => (app.isPackaged ? undefined : inBuild(process.platform === "win32" ? "icon.ico" : "icon.png")),
	toastIcon: () => (app.isPackaged ? path.join(process.resourcesPath, "icon.png") : inBuild("icon.png")),
};

function readJson(file) {
	try {
		return JSON.parse(fs.readFileSync(file, "utf8"));
	} catch {
		return null;
	}
}

function writeJson(file, value) {
	try {
		fs.mkdirSync(path.dirname(file), { recursive: true });
		fs.writeFileSync(file, JSON.stringify(value));
	} catch {}
}

function log(line) {
	const stamped = `[${new Date().toISOString()}] ${line}`;
	// Writing to a pipe whose reader has gone fails with EPIPE.
	try {
		console.log(stamped);
	} catch {}
	try {
		fs.mkdirSync(path.dirname(files.log()), { recursive: true });
		fs.appendFileSync(files.log(), `${stamped}\n`);
	} catch {}
}

module.exports = { files, readJson, writeJson, log };
