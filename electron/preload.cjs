"use strict";

const { contextBridge, ipcRenderer } = require("electron");

function follow(subscribe, unsubscribe) {
	return (listener) => {
		const heard = (_event, news) => listener(news);
		subscribe(heard);
		return () => unsubscribe(heard);
	};
}

let settingsListener = null;
let settingsAskedFor = null;
ipcRenderer.on("lanna:open-settings", (_event, section) => {
	if (settingsListener) settingsListener(section);
	else settingsAskedFor = { section };
});

const askYouTube = (op, list) => ipcRenderer.invoke("lanna:youtube", { op, list });

contextBridge.exposeInMainWorld("lanna", {
	platform: process.platform,
	expandWindow: () => ipcRenderer.send("lanna:expand-window"),
	setTheme: (night) => ipcRenderer.send("lanna:theme", night === true),
	getZoom: () => ipcRenderer.invoke("lanna:zoom:get"),
	onZoom: follow(
		(heard) => ipcRenderer.on("lanna:zoom", heard),
		(heard) => ipcRenderer.off("lanna:zoom", heard),
	),
	getUpdateState: () => ipcRenderer.invoke("lanna:update:get"),
	checkForUpdates: () => ipcRenderer.invoke("lanna:update:check"),
	installUpdate: () => ipcRenderer.send("lanna:update-install"),
	onUpdateStatus: follow(
		(heard) => ipcRenderer.on("lanna:update-status", heard),
		(heard) => ipcRenderer.off("lanna:update-status", heard),
	),
	onOpenSettings: (listener) => {
		settingsListener = listener;
		if (settingsAskedFor) listener(settingsAskedFor.section);
		settingsAskedFor = null;
		return () => {
			if (settingsListener === listener) settingsListener = null;
		};
	},
	storage: {
		cacheSize: () => ipcRenderer.invoke("lanna:storage:cache-size"),
		clearCache: () => ipcRenderer.invoke("lanna:storage:clear-cache"),
	},
	notifications: {
		notify: (payload) => ipcRenderer.invoke("lanna:notify", payload),
		dismissHidden: (hidden) => ipcRenderer.invoke("lanna:notifications:dismiss-hidden", hidden),
		onOpen: follow(
			(heard) => ipcRenderer.on("lanna:notification-open", heard),
			(heard) => ipcRenderer.off("lanna:notification-open", heard),
		),
	},
	alarm: {
		ring: (payload) => ipcRenderer.invoke("lanna:alarm:ring", payload),
		stop: () => ipcRenderer.invoke("lanna:alarm:stop"),
		keepAwake: (mode) => ipcRenderer.invoke("lanna:alarm:keep-awake", mode),
	},
	youtube: {
		status: () => askYouTube("status"),
		connect: () => askYouTube("connect"),
		read: (list) => askYouTube("read", list),
		account: () => askYouTube("account"),
		disconnect: () => askYouTube("disconnect"),
	},
});
