"use strict";

// The local server answers its API only to requests carrying a secret made fresh at each start.
// This attaches it to what the app's own page sends, and strips it from everything else.

const HEADER = "x-lanna-desktop";

function originOf(address) {
	return URL.canParse(address) ? new URL(address).origin : null;
}

function isApiAddress(address, origin) {
	if (!URL.canParse(address)) return false;
	const { origin: target, username, password, pathname } = new URL(address);
	return target === origin && !username && !password && (pathname === "/api" || pathname.startsWith("/api/"));
}

function sentByAppPage({ webContentsId, webContents, frame, initiatorOrigin }, origin, windows) {
	const page = windows.find((win) => !win.isDestroyed() && win.webContents.id === webContentsId)?.webContents;
	return (
		page !== undefined &&
		!page.isDestroyed() &&
		(webContents ?? page) === page &&
		Boolean(frame) &&
		frame === page.mainFrame &&
		originOf(frame.url) === origin &&
		(initiatorOrigin ?? origin) === origin
	);
}

function desktopAPIHeaders(details, origin, secret, windows) {
	const headers = Object.fromEntries(
		Object.entries(details.requestHeaders).filter(([name]) => name.toLowerCase() !== HEADER),
	);
	if (secret && isApiAddress(details.url, origin) && sentByAppPage(details, origin, windows)) headers[HEADER] = secret;
	return headers;
}

function trustedSender({ sender, senderFrame }, origin, BrowserWindow) {
	return (
		Boolean(BrowserWindow.fromWebContents(sender)) &&
		Boolean(senderFrame) &&
		senderFrame === sender.mainFrame &&
		originOf(senderFrame.url) === origin
	);
}

module.exports = { desktopAPIHeaders, trustedSender, HEADER };
