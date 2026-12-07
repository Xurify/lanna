"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useNotifyHub } from "@/components/server-events";
import type { DiscoverStateView } from "@/src/core";

type State = DiscoverStateView;

export const DISCOVER_SSE_DEBOUNCE_MS = 250;
export const DISCOVER_ACTIVE_FALLBACK_MS = 10_000;

export interface DiscoverSyncHub {
	subscribe(type: "activity-changed", callback: () => void): () => void;
	onResync(callback: () => void): () => void;
}

export interface DiscoverSyncClock {
	setTimeout(callback: () => void, ms: number): number | ReturnType<typeof setTimeout>;
	clearTimeout(handle: number | ReturnType<typeof setTimeout>): void;
}

export function wireDiscoverSync(options: {
	hub: DiscoverSyncHub | null;
	isRunning: () => boolean;
	hasMissingAvatars: () => boolean;
	onReload: () => void;
	debounceMs?: number;
	fallbackMs?: number;
	clock?: DiscoverSyncClock;
}): () => void {
	const debounceMs = options.debounceMs ?? DISCOVER_SSE_DEBOUNCE_MS;
	const fallbackMs = options.fallbackMs ?? DISCOVER_ACTIVE_FALLBACK_MS;
	const clock: DiscoverSyncClock = options.clock ?? {
		setTimeout: (callback, ms) => window.setTimeout(callback, ms),
		clearTimeout: (handle) => window.clearTimeout(handle as number),
	};

	let disposed = false;
	let debounceTimer: number | ReturnType<typeof setTimeout> | null = null;
	let fallbackTimer: number | ReturnType<typeof setTimeout> | null = null;

	const clearFallback = () => {
		if (fallbackTimer !== null) {
			clock.clearTimeout(fallbackTimer);
			fallbackTimer = null;
		}
	};

	const scheduleFallback = () => {
		clearFallback();
		if (disposed || !options.isRunning()) return;
		fallbackTimer = clock.setTimeout(() => {
			fallbackTimer = null;
			if (disposed || !options.isRunning()) return;
			options.onReload();
			scheduleFallback();
		}, fallbackMs);
	};

	const scheduleReload = () => {
		if (disposed) return;
		if (debounceTimer !== null) clock.clearTimeout(debounceTimer);
		debounceTimer = clock.setTimeout(() => {
			debounceTimer = null;
			if (disposed) return;
			options.onReload();
			scheduleFallback();
		}, debounceMs);
	};

	const offEvent = options.hub?.subscribe("activity-changed", scheduleReload);

	const offResync = options.hub?.onResync(() => {
		if (disposed) return;
		if (options.isRunning() || options.hasMissingAvatars()) {
			options.onReload();
			scheduleFallback();
		}
	});

	scheduleFallback();

	return () => {
		disposed = true;
		if (debounceTimer !== null) clock.clearTimeout(debounceTimer);
		clearFallback();
		offEvent?.();
		offResync?.();
	};
}

export async function post(body: Record<string, unknown>): Promise<{ ok: boolean; body: Record<string, unknown> }> {
	try {
		const response = await fetch("/api/watch/discover", {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify(body),
		});
		return {
			ok: response.ok,
			body: (await response.json().catch(() => ({}))) as Record<string, unknown>,
		};
	} catch (error) {
		return {
			ok: false,
			body: { message: error instanceof Error ? error.message : String(error) },
		};
	}
}

export function useDiscover(initial: State | null) {
	const [state, setState] = useState<State | null>(initial);
	const hub = useNotifyHub();
	const load = useCallback(async () => {
		try {
			const response = await fetch("/api/watch/discover");
			if (response.ok) setState((await response.json()) as State);
		} catch {
			// Keep existing state on network blip.
		}
	}, []);
	useEffect(() => {
		if (!initial) void load();
	}, [load, initial]);

	const running = state?.refresh.running ?? false;
	const missingAvatars = !!state && [...state.creators, ...state.suggestions].some((creator) => !creator.avatar);
	const runningRef = useRef(running);
	runningRef.current = running;
	const missingAvatarsRef = useRef(missingAvatars);
	missingAvatarsRef.current = missingAvatars;

	useEffect(() => {
		return wireDiscoverSync({
			hub,
			isRunning: () => runningRef.current,
			hasMissingAvatars: () => missingAvatarsRef.current,
			onReload: () => void load(),
		});
	}, [hub, running, load]);

	const apply = useCallback((body: Record<string, unknown>) => {
		const next = (body.state ?? body) as State;
		if (next && Array.isArray(next.picks)) setState(next);
	}, []);
	return { state, setState, load, apply };
}

export type Discover = ReturnType<typeof useDiscover>;
