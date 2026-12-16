import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	createNotifyHub,
	wireVisibleSource,
	type NotifySource,
	type PageLifecycleTarget,
	type VisibilityTarget,
} from "../components/server-events.tsx";

function createFakeVisibility(initial: DocumentVisibilityState = "visible") {
	let state: DocumentVisibilityState = initial;
	const listeners = new Set<() => void>();
	const target: VisibilityTarget = {
		get visibilityState() {
			return state;
		},
		addEventListener(_type, listener) {
			listeners.add(listener);
		},
		removeEventListener(_type, listener) {
			listeners.delete(listener);
		},
	};
	return {
		target,
		set(next: DocumentVisibilityState) {
			state = next;
			for (const listener of [...listeners]) listener();
		},
	};
}

function createFakeWindow() {
	const listeners: Record<"pagehide" | "pageshow", Set<() => void>> = {
		pagehide: new Set(),
		pageshow: new Set(),
	};
	const target: PageLifecycleTarget = {
		addEventListener(type, listener) {
			listeners[type].add(listener);
		},
		removeEventListener(type, listener) {
			listeners[type].delete(listener);
		},
	};
	return {
		target,
		emit(type: "pagehide" | "pageshow") {
			for (const listener of [...listeners[type]]) listener();
		},
	};
}

describe("wireVisibleSource", () => {
	it("closes the SSE stream when hidden and reconnects with resync when visible again", async () => {
		const visibility = createFakeVisibility("visible");
		const win = createFakeWindow();
		const hub = createNotifyHub();
		let resyncs = 0;
		hub.onResync(() => {
			resyncs++;
		});

		const sources: Array<{ closed: boolean; fireOpen: () => void }> = [];
		const connect = (): NotifySource => {
			let openHandler: (() => void) | null = null;
			const record = {
				closed: false,
				fireOpen: () => openHandler?.(),
			};
			sources.push(record);
			return {
				close() {
					record.closed = true;
				},
				onOpen(cb) {
					openHandler = cb;
				},
				onEvent() {},
			};
		};

		const cleanup = wireVisibleSource(connect, hub, {
			doc: visibility.target,
			win: win.target,
			hideDelayMs: 10,
		});
		assert.equal(sources.length, 1);
		sources[0]!.fireOpen();
		assert.equal(resyncs, 1);

		visibility.set("hidden");
		await new Promise((resolve) => setTimeout(resolve, 25));
		assert.equal(sources[0]!.closed, true);

		visibility.set("visible");
		assert.equal(sources.length, 2);
		sources[1]!.fireOpen();
		assert.equal(resyncs, 2);

		win.emit("pagehide");
		assert.equal(sources[1]!.closed, true);

		win.emit("pageshow");
		assert.equal(sources.length, 3);

		cleanup();
		assert.equal(sources[2]!.closed, true);
	});

	it("keeps the stream open when the tab returns before the hide delay expires", async () => {
		const visibility = createFakeVisibility("visible");
		const win = createFakeWindow();
		const hub = createNotifyHub();
		let opens = 0;
		let closes = 0;
		const cleanup = wireVisibleSource(
			() => {
				opens++;
				return {
					close() {
						closes++;
					},
					onOpen() {},
					onEvent() {},
				};
			},
			hub,
			{ doc: visibility.target, win: win.target, hideDelayMs: 60 },
		);

		visibility.set("hidden");
		await new Promise((resolve) => setTimeout(resolve, 10));
		visibility.set("visible");
		await new Promise((resolve) => setTimeout(resolve, 70));

		assert.equal(opens, 1);
		assert.equal(closes, 0);
		cleanup();
		assert.equal(closes, 1);
	});
});
