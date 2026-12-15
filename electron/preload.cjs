const { contextBridge, ipcRenderer } = require("electron");

let openSettingsListener = null;
let pendingOpenSettings = null;
ipcRenderer.on("lanna:open-settings", (_event, section) => {
	if (openSettingsListener) openSettingsListener(section);
	else pendingOpenSettings = section;
});

contextBridge.exposeInMainWorld("lanna", {
	platform: process.platform,
	expandWindow: () => ipcRenderer.send("lanna:expand-window"),
	setTheme: (night) => ipcRenderer.send("lanna:theme", night === true),
	onZoom: (cb) => {
		const listener = (_event, factor) => cb(factor);
		ipcRenderer.on("lanna:zoom", listener);
		return () => ipcRenderer.removeListener("lanna:zoom", listener);
	},
	getZoom: () => ipcRenderer.invoke("lanna:zoom:get"),
	onUpdateStatus: (cb) => {
		const listener = (_event, status) => cb(status);
		ipcRenderer.on("lanna:update-status", listener);
		return () => ipcRenderer.removeListener("lanna:update-status", listener);
	},
	installUpdate: () => ipcRenderer.send("lanna:update-install"),
	getUpdateState: () => ipcRenderer.invoke("lanna:update:get"),
	checkForUpdates: () => ipcRenderer.invoke("lanna:update:check"),
	storage: {
		cacheSize: () => ipcRenderer.invoke("lanna:storage:cache-size"),
		clearCache: () => ipcRenderer.invoke("lanna:storage:clear-cache"),
	},
	fonts: {
		list: () => ipcRenderer.invoke("lanna:fonts:list"),
	},
	notifications: {
		notify: (payload) => ipcRenderer.invoke("lanna:notify", payload),
		dismissHidden: (hidden) => ipcRenderer.invoke("lanna:notifications:dismiss-hidden", hidden),
		onOpen: (cb) => {
			const listener = (_event, id) => cb(id);
			ipcRenderer.on("lanna:notification-open", listener);
			return () => ipcRenderer.removeListener("lanna:notification-open", listener);
		},
	},
	alarm: {
		ring: (payload) => ipcRenderer.invoke("lanna:alarm:ring", payload),
		stop: () => ipcRenderer.invoke("lanna:alarm:stop"),
		keepAwake: (mode) => ipcRenderer.invoke("lanna:alarm:keep-awake", mode),
	},
	youtube: {
		status: () => ipcRenderer.invoke("lanna:youtube", { op: "status" }),
		connect: () => ipcRenderer.invoke("lanna:youtube", { op: "connect" }),
		read: (list) => ipcRenderer.invoke("lanna:youtube", { op: "read", list }),
		account: () => ipcRenderer.invoke("lanna:youtube", { op: "account" }),
		disconnect: () => ipcRenderer.invoke("lanna:youtube", { op: "disconnect" }),
	},
	onOpenSettings: (cb) => {
		openSettingsListener = cb;
		if (pendingOpenSettings !== null) {
			const section = pendingOpenSettings;
			pendingOpenSettings = null;
			cb(section);
		}
		return () => {
			if (openSettingsListener === cb) openSettingsListener = null;
		};
	},
});
