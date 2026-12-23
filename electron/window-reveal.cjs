function revealOrReopen({ BrowserWindow, reopen }) {
	const win = BrowserWindow.getAllWindows()[0];
	if (!win) return reopen ? reopen() : null;
	if (win.isMinimized()) win.restore();
	if (!win.isVisible()) win.show();
	win.focus();
	return win;
}

module.exports = { revealOrReopen };
