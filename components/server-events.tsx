"use client";

// EventSource reconnects automatically after a dropped connection, and its open event fires again on each reconnect.
import { createContext, useContext, useEffect, useMemo, useRef, type ReactNode } from "react";
import { SERVER_EVENT_TYPES, type ServerEventType, type ServerEvents } from "@/src/core";

export const ACTIVE_JOB_FALLBACK_MS = 30_000;

export interface NotifySource {
	close(): void;
	onOpen(callback: () => void): void;
	onEvent(name: string, callback: (data: string) => void): void;
}

function openEventsChannel(): NotifySource {
	const eventSource = new EventSource("/api/events");
	const listeners: Array<{ name: string; listener: EventListener }> = [];
	return {
		close: () => {
			eventSource.onopen = null;
			for (const entry of listeners) eventSource.removeEventListener(entry.name, entry.listener);
			listeners.length = 0;
			eventSource.close();
		},
		onOpen: (callback) => {
			eventSource.onopen = () => callback();
		},
		onEvent: (name, callback) => {
			const listener: EventListener = (event) => callback((event as MessageEvent).data);
			listeners.push({ name, listener });
			eventSource.addEventListener(name, listener);
		},
	};
}

export function createNotifyHub() {
	const byType = new Map<string, Set<(data: never) => void>>();
	const resyncs = new Set<() => void>();
	return {
		subscribe<K extends ServerEventType>(type: K, callback: (payload: ServerEvents[K]) => void) {
			const set = byType.get(type) ?? new Set<(data: never) => void>();
			byType.set(type, set);
			const slot = callback as unknown as (data: never) => void;
			set.add(slot);
			return () => set.delete(slot);
		},
		onResync(callback: () => void) {
			resyncs.add(callback);
			return () => resyncs.delete(callback);
		},
		dispatch(name: string, raw: string) {
			const set = byType.get(name);
			if (!set) return;
			let payload: unknown;
			try {
				payload = JSON.parse(raw);
			} catch (error) {
				console.error(`[events] unparseable frame for ${name}:`, error);
				return;
			}
			for (const callback of [...set]) {
				try {
					(callback as unknown as (data: unknown) => void)(payload);
				} catch (error) {
					console.error(`[events] ${name} handler failed:`, error);
				}
			}
		},
		fireOpen() {
			for (const callback of [...resyncs]) {
				try {
					callback();
				} catch (error) {
					console.error("[events] resync handler failed:", error);
				}
			}
		},
	};
}

export function wireSource(source: NotifySource, hub: ReturnType<typeof createNotifyHub>): () => void {
	for (const name of SERVER_EVENT_TYPES) source.onEvent(name, (raw) => hub.dispatch(name, raw));
	source.onOpen(() => hub.fireOpen());
	return () => source.close();
}

export interface VisibilityTarget {
	readonly visibilityState: DocumentVisibilityState;
	addEventListener(type: "visibilitychange", listener: () => void): void;
	removeEventListener(type: "visibilitychange", listener: () => void): void;
}

export interface PageLifecycleTarget {
	addEventListener(type: "pagehide" | "pageshow", listener: () => void): void;
	removeEventListener(type: "pagehide" | "pageshow", listener: () => void): void;
}

const HIDDEN_DISCONNECT_MS = 15_000;

export function wireVisibleSource(
	connect: () => NotifySource,
	hub: ReturnType<typeof createNotifyHub>,
	options: {
		doc?: VisibilityTarget;
		win?: PageLifecycleTarget;
		hideDelayMs?: number;
	} = {},
): () => void {
	const doc = options.doc ?? (typeof document !== "undefined" ? document : undefined);
	const win = options.win ?? (typeof window !== "undefined" ? window : undefined);
	const hideDelayMs = options.hideDelayMs ?? HIDDEN_DISCONNECT_MS;
	let disconnect: (() => void) | null = null;
	let hideTimer: ReturnType<typeof setTimeout> | null = null;

	const clearHideTimer = () => {
		if (hideTimer !== null) {
			clearTimeout(hideTimer);
			hideTimer = null;
		}
	};
	const open = () => {
		clearHideTimer();
		if (disconnect) return;
		disconnect = wireSource(connect(), hub);
	};
	const close = () => {
		clearHideTimer();
		if (!disconnect) return;
		const stop = disconnect;
		disconnect = null;
		stop();
	};
	const onVisibilityChange = () => {
		if (!doc) return;
		if (doc.visibilityState === "hidden") {
			if (hideDelayMs <= 0) {
				close();
				return;
			}
			clearHideTimer();
			hideTimer = setTimeout(close, hideDelayMs);
		} else {
			open();
		}
	};
	const onPageHide = () => close();
	const onPageShow = () => {
		if (!doc || doc.visibilityState !== "hidden") open();
	};

	if (!doc || doc.visibilityState !== "hidden") open();
	doc?.addEventListener("visibilitychange", onVisibilityChange);
	win?.addEventListener("pagehide", onPageHide);
	win?.addEventListener("pageshow", onPageShow);

	return () => {
		doc?.removeEventListener("visibilitychange", onVisibilityChange);
		win?.removeEventListener("pagehide", onPageHide);
		win?.removeEventListener("pageshow", onPageShow);
		close();
	};
}

export function wireVisibilityFallback(options: {
	active: boolean;
	intervalMs?: number;
	onTick: () => void;
}): () => void {
	if (!options.active || typeof window === "undefined" || typeof document === "undefined") return () => {};
	const intervalMs = options.intervalMs ?? ACTIVE_JOB_FALLBACK_MS;
	let disposed = false;
	let timer: number | null = null;
	let lastTickAt = Date.now();

	const clearPending = () => {
		if (timer !== null) {
			window.clearTimeout(timer);
			timer = null;
		}
	};

	const scheduleNext = () => {
		clearPending();
		if (disposed || document.visibilityState === "hidden") return;
		timer = window.setTimeout(() => {
			timer = null;
			if (disposed || document.visibilityState === "hidden") return;
			lastTickAt = Date.now();
			options.onTick();
			scheduleNext();
		}, intervalMs);
	};

	const onVisibilityChange = () => {
		if (disposed) return;
		if (document.visibilityState === "hidden") {
			clearPending();
			return;
		}
		if (Date.now() - lastTickAt >= 1000) {
			lastTickAt = Date.now();
			options.onTick();
		}
		scheduleNext();
	};

	document.addEventListener("visibilitychange", onVisibilityChange);
	scheduleNext();

	return () => {
		disposed = true;
		clearPending();
		document.removeEventListener("visibilitychange", onVisibilityChange);
	};
}

const EventsContext = createContext<ReturnType<typeof createNotifyHub> | null>(null);

export function useNotifyHub() {
	return useContext(EventsContext);
}

export function ServerEventsProvider({ children, connect }: { children: ReactNode; connect?: () => NotifySource }) {
	const hub = useMemo(() => createNotifyHub(), []);
	useEffect(() => wireVisibleSource(connect ?? openEventsChannel, hub), [hub, connect]);
	return <EventsContext.Provider value={hub}>{children}</EventsContext.Provider>;
}

export function useServerEvent<K extends ServerEventType>(type: K, callback: (payload: ServerEvents[K]) => void): void {
	const hub = useContext(EventsContext);
	if (!hub) throw new Error("useServerEvent requires <ServerEventsProvider>");
	const callbackRef = useRef(callback);
	callbackRef.current = callback;
	useEffect(() => {
		const off = hub.subscribe(type, (payload) => callbackRef.current(payload));
		return () => {
			off();
		};
	}, [hub, type]);
}

export function useServerResync(callback: () => void): void {
	const hub = useContext(EventsContext);
	if (!hub) throw new Error("useServerResync requires <ServerEventsProvider>");
	const callbackRef = useRef(callback);
	callbackRef.current = callback;
	useEffect(() => {
		const off = hub.onResync(() => callbackRef.current());
		return () => {
			off();
		};
	}, [hub]);
}

export function useServerPushSync<K extends ServerEventType>(
	type: K,
	onRefresh: () => void,
	options: { active?: boolean; debounceMs?: number; fallbackMs?: number; resyncWhenIdle?: boolean } = {},
): void {
	const hub = useNotifyHub();
	const active = options.active ?? false;
	const debounceMs = options.debounceMs ?? 150;
	const fallbackMs = options.fallbackMs ?? ACTIVE_JOB_FALLBACK_MS;
	const resyncWhenIdle = options.resyncWhenIdle ?? true;
	const refreshRef = useRef(onRefresh);
	refreshRef.current = onRefresh;
	const activeRef = useRef(active);
	activeRef.current = active;

	useEffect(() => {
		if (!hub) return;
		let debounceTimer: number | null = null;
		const scheduleRefresh = () => {
			if (debounceMs <= 0) {
				refreshRef.current();
				return;
			}
			if (debounceTimer !== null) window.clearTimeout(debounceTimer);
			debounceTimer = window.setTimeout(() => {
				debounceTimer = null;
				refreshRef.current();
			}, debounceMs);
		};
		const offEvent = hub.subscribe(type, scheduleRefresh);
		const offResync = hub.onResync(() => {
			if (resyncWhenIdle || activeRef.current) scheduleRefresh();
		});
		return () => {
			if (debounceTimer !== null) window.clearTimeout(debounceTimer);
			offEvent();
			offResync();
		};
	}, [hub, type, debounceMs, resyncWhenIdle]);

	useEffect(() => {
		return wireVisibilityFallback({
			active,
			intervalMs: fallbackMs,
			onTick: () => refreshRef.current(),
		});
	}, [active, fallbackMs]);
}
