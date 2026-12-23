import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { describe, test } from "node:test";

const require = createRequire(import.meta.url);
const { revealOrReopen } = require("../electron/window-reveal.cjs") as {
	revealOrReopen: (options: {
		BrowserWindow: { getAllWindows: () => FakeWindow[] };
		reopen: (() => FakeWindow) | null;
	}) => FakeWindow | null;
};

class FakeWindow {
	visible = false;
	minimized = false;
	calls: string[] = [];
	isVisible() {
		return this.visible;
	}
	isMinimized() {
		return this.minimized;
	}
	show() {
		this.calls.push("show");
		this.visible = true;
	}
	restore() {
		this.calls.push("restore");
		this.minimized = false;
	}
	focus() {
		this.calls.push("focus");
	}
}

describe("electron/window-reveal", () => {
	test("a second launch restores and shows a hidden, minimized window", () => {
		const win = new FakeWindow();
		win.minimized = true;
		revealOrReopen({ BrowserWindow: { getAllWindows: () => [win] }, reopen: null });
		assert.deepEqual(win.calls, ["restore", "show", "focus"]);
	});

	test("a second launch only focuses a window already on screen", () => {
		const win = new FakeWindow();
		win.visible = true;
		revealOrReopen({ BrowserWindow: { getAllWindows: () => [win] }, reopen: null });
		assert.deepEqual(win.calls, ["focus"]);
	});

	test("a second launch reopens a window when none is left", () => {
		const fresh = new FakeWindow();
		const result = revealOrReopen({ BrowserWindow: { getAllWindows: () => [] }, reopen: () => fresh });
		assert.equal(result, fresh);
	});

	test("a second launch during startup leaves the first window to open", () => {
		assert.equal(revealOrReopen({ BrowserWindow: { getAllWindows: () => [] }, reopen: null }), null);
	});
});
