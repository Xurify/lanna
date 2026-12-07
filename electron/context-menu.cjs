// Electron shows no context menu unless the app builds one.
// A page that calls preventDefault on a right-click stops Chromium from sending that event to the shell.

"use strict";

function contextMenuTemplate(params, ownOrigin, act) {
	const items = [];
	let link = null;
	try {
		const u = params.linkURL ? new URL(params.linkURL) : null;
		if (u && (u.protocol === "https:" || u.protocol === "http:") && u.origin !== ownOrigin) link = u.toString();
	} catch {
		link = null;
	}
	if (link) {
		items.push({ label: "Copy link", click: () => act.copy(link) });
		items.push({ label: "Open in browser", click: () => act.open(link) });
	}
	const editing = [];
	if (params.isEditable) {
		editing.push(
			{ role: "cut", enabled: !!params.editFlags?.canCut },
			{ role: "copy", enabled: !!params.editFlags?.canCopy },
			{ role: "paste", enabled: !!params.editFlags?.canPaste },
			{ type: "separator" },
			{ role: "selectAll" },
		);
	} else if ((params.selectionText ?? "").trim()) {
		editing.push({ role: "copy" });
	}
	if (items.length && editing.length) items.push({ type: "separator" });
	return [...items, ...editing];
}

function attachContextMenu(win, ownOrigin, { Menu, clipboard, shell }) {
	win.webContents.on("context-menu", (_event, params) => {
		const template = contextMenuTemplate(params, ownOrigin(), {
			copy: (text) => clipboard.writeText(text),
			open: (url) => void shell.openExternal(url),
		});
		if (template.length) Menu.buildFromTemplate(template).popup({ window: win });
	});
}

module.exports = { contextMenuTemplate, attachContextMenu };
