"use client";

/**
 * THE NOTIFICATION CHANNEL'S CLIENT HALF (push-architecture slice 3,
 * 2026-10-02): ONE EventSource("/api/events") per open window, held for
 * the window's lifetime — the channel that retires the app's poll
 * lattice. Every server-initiated change arrives as a named SSE frame;
 * consumers respond by fetching truth (notify → fetch, the architecture's
 * whole trick — see src/core/events.ts and server/events-stream.ts).
 *
 * This file is the ONE place in the app that knows EventSource exists.
 * Auto-reconnect is EventSource's own — never fought, always exploited:
 * every (re)open fires the resync callbacks, so a reconnect heals with
 * one ordinary fetch per consumer (a dev-server restart self-heals here).
 *
 * Shape: the provider holds a hub (window-local fan-out — the client twin
 * of the server bus; per-window, NOT globalThis: each window's connection
 * is its own) and wires ONE source into it. The hooks are thin: latest-ref
 * callbacks (events fire between renders — never trust a stale closure)
 * plus hub membership for the component's lifetime.
 *
 * TEST SEAM: `connect` injects the source factory — the hub + wiring are
 * plain functions the tests drive directly (no React, no server); the
 * React glue is an adapter seam like lanna:turn-state (untested by
 * precedent, components/session.ts).
 */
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
	useEffect(() => wireSource((connect ?? openEventsChannel)(), hub), [hub, connect]);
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
