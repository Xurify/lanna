"use strict";

const { spawn, spawnSync } = require("node:child_process");
const net = require("node:net");
const path = require("node:path");
const { files, log, readJson, writeJson } = require("./files.cjs");
const { choosePort, readPreferredPort } = require("./server-port.cjs");

const TIME_TO_STOP_MS = 2500;

let server = null;
let stopping = null;

function listenOnce(port) {
	return new Promise((resolve, reject) => {
		const probe = net.createServer();
		probe.once("error", reject);
		probe.listen(port, "127.0.0.1", () => {
			const taken = probe.address().port;
			probe.close(() => resolve(taken));
		});
	});
}

function pickPort() {
	const remembered = readJson(files.port())?.port;
	return choosePort({
		canBind: (port) =>
			listenOnce(port).then(
				() => true,
				() => false,
			),
		fallback: () => listenOnce(0),
		remember: (port) => writeJson(files.port(), { port }),
		remembered: Number.isInteger(remembered) ? remembered : null,
		preferred: readPreferredPort(files.settings()) ?? undefined,
	});
}

function startServer(port, apiSecret) {
	const entry = path.join(process.resourcesPath, "server", "standalone", "server.js");
	// On macOS, Next's native title setter registers this Node-mode process as a second app in the Dock.
	const guard =
		process.platform === "darwin" ? ["--require", path.join(process.resourcesPath, "server-title-guard.cjs")] : [];
	log(`starting server: ${entry}`);
	const started = spawn(process.execPath, [...guard, entry], {
		cwd: path.dirname(entry),
		env: {
			...process.env,
			ELECTRON_RUN_AS_NODE: "1",
			NODE_ENV: "production",
			PORT: String(port),
			// The Next standalone server listens on 0.0.0.0 unless HOSTNAME is set.
			HOSTNAME: "127.0.0.1",
			LANNA_DATA_DIR: files.data(),
			LANNA_AUTH_FILE: files.keys(),
			LANNA_DESKTOP_SERVER: "1",
			LANNA_DESKTOP_API_SECRET: apiSecret,
		},
		stdio: ["ignore", "pipe", "pipe", "ipc"],
	});
	for (const output of [started.stdout, started.stderr])
		output.on("data", (chunk) => {
			for (const line of chunk.toString().trimEnd().split("\n")) if (line) log(`server: ${line}`);
		});
	started.once("exit", (code, signal) => {
		log(`server exited (code=${code} signal=${signal})`);
		if (server === started) server = null;
	});
	server = started;
	return started;
}

function serverIsRunning() {
	return server !== null && server.exitCode === null && server.signalCode === null;
}

function stopServerNow() {
	if (!serverIsRunning()) return;
	// Windows has no process groups; only taskkill /T ends the children too, and it needs the parent still alive.
	if (process.platform === "win32")
		spawnSync("taskkill", ["/PID", String(server.pid), "/T", "/F"], { stdio: "ignore", windowsHide: true });
	try {
		server.kill("SIGKILL");
	} catch {}
	server = null;
}

function stopServer() {
	if (!serverIsRunning()) return Promise.resolve();
	stopping ??= new Promise((resolve) => {
		const finish = () => {
			clearTimeout(deadline);
			stopping = null;
			resolve();
		};
		const deadline = setTimeout(() => {
			stopServerNow();
			finish();
		}, TIME_TO_STOP_MS);
		server.once("exit", finish);
		server.kill("SIGTERM");
	});
	return stopping;
}

module.exports = { pickPort, startServer, serverIsRunning, stopServer, stopServerNow };
