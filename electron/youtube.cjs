"use strict";

// YouTube's Data API gives no watch history or recommendations; those pages need a signed-in session.
// Google may refuse a sign-in from a window it does not recognize as a browser.

const PARTITION = "persist:lanna-youtube";
const SIGN_IN =
	"https://accounts.google.com/ServiceLogin?service=youtube&passive=true&continue=" +
	encodeURIComponent(
		"https://www.youtube.com/signin?action_handle_signin=true&app=desktop&next=https%3A%2F%2Fwww.youtube.com%2F",
	);
const LISTS = {
	history: "https://www.youtube.com/feed/history",
	recommended: "https://www.youtube.com/",
	subscriptions: "https://www.youtube.com/feed/channels",
};
const ACCOUNT = "https://www.youtube.com/getAccountSwitcherEndpoint";
const MAX_PAGE = 12_000_000;
const MAX_ACCOUNT = 2_000_000;

function allowedUrl(target) {
	try {
		const u = new URL(target);
		if (u.protocol !== "https:") return false;
		return /(^|\.)(google\.com|google\.[a-z]{2,3}(\.[a-z]{2})?|youtube\.com|gstatic\.com|googleusercontent\.com)$/.test(
			u.hostname,
		);
	} catch {
		return false;
	}
}

function createYouTube({ session, BrowserWindow, userAgent }) {
	let win = null;
	let pending = null;
	const ses = () => {
		const s = session.fromPartition(PARTITION);
		if (userAgent && s.getUserAgent() !== userAgent) s.setUserAgent(userAgent);
		return s;
	};

	async function signedIn() {
		const cookies = await ses().cookies.get({ domain: "youtube.com" });
		return cookies.some((c) => c.name === "LOGIN_INFO" || c.name === "SAPISID" || c.name === "__Secure-3PAPISID");
	}

	function connect(parent) {
		if (pending && win && !win.isDestroyed()) {
			win.focus();
			return pending;
		}
		pending = new Promise((resolve) => {
			win = new BrowserWindow({
				...(parent ? { parent } : {}),
				width: 520,
				height: 760,
				title: "Sign in to YouTube",
				autoHideMenuBar: true,
				webPreferences: { partition: PARTITION, sandbox: true, contextIsolation: true, nodeIntegration: false },
			});
			const contents = win.webContents;
			let done = false;
			const finish = (connected) => {
				if (done) return;
				done = true;
				pending = null;
				resolve({ available: true, connected });
				if (win && !win.isDestroyed()) win.close();
			};
			contents.setWindowOpenHandler(({ url }) => {
				if (allowedUrl(url)) void contents.loadURL(url);
				return { action: "deny" };
			});
			contents.on("will-navigate", (event, target) => {
				if (!allowedUrl(target)) event.preventDefault();
			});
			contents.on("did-navigate", async (_event, target) => {
				try {
					if (new URL(target).hostname === "www.youtube.com" && (await signedIn())) finish(true);
				} catch {}
			});
			win.on("closed", () => {
				win = null;
				if (!done) void signedIn().then(finish, () => finish(false));
			});
			void win.loadURL(SIGN_IN);
		});
		return pending;
	}

	async function read(list) {
		const url = LISTS[list];
		if (!url) throw new Error("Unknown YouTube list.");
		if (!(await signedIn())) return { signedIn: false };
		const res = await ses().fetch(url, { credentials: "include", headers: { "accept-language": "en-US,en;q=0.9" } });
		if (!res.ok) throw new Error(`YouTube answered ${res.status}.`);
		const html = await res.text();
		return { signedIn: true, html: html.length > MAX_PAGE ? html.slice(0, MAX_PAGE) : html };
	}

	async function account() {
		if (!(await signedIn())) return { signedIn: false };
		const res = await ses().fetch(ACCOUNT, {
			credentials: "include",
			headers: { "accept-language": "en-US,en;q=0.9", "x-origin": "https://www.youtube.com" },
		});
		if (!res.ok) throw new Error(`YouTube answered ${res.status}.`);
		const text = await res.text();
		return { signedIn: true, text: text.length > MAX_ACCOUNT ? text.slice(0, MAX_ACCOUNT) : text };
	}

	async function disconnect() {
		if (win && !win.isDestroyed()) win.close();
		await ses().clearStorageData();
		await ses().clearCache();
		return { available: true, connected: false };
	}

	return {
		status: async () => ({ available: true, connected: await signedIn() }),
		connect,
		read,
		account,
		disconnect,
	};
}

function registerYouTubeIPC(ipcMain, { trusted, youtube, BrowserWindow }) {
	ipcMain.handle("lanna:youtube", async (event, command) => {
		if (!trusted(event)) throw new Error("Untrusted desktop request.");
		const op = command && command.op;
		if (op === "status") return youtube.status();
		if (op === "connect") return youtube.connect(BrowserWindow.fromWebContents(event.sender) ?? undefined);
		if (op === "read" && typeof command.list === "string" && Object.hasOwn(LISTS, command.list))
			return youtube.read(command.list);
		if (op === "account") return youtube.account();
		if (op === "disconnect") return youtube.disconnect();
		throw new Error("Unsupported YouTube request.");
	});
}

module.exports = { createYouTube, registerYouTubeIPC, allowedUrl, PARTITION };
