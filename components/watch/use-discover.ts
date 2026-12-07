"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { DiscoverStateView } from "@/src/core";

type State = DiscoverStateView;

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
	useEffect(() => {
		if (!running) return;
		const timer = window.setInterval(() => void load(), 2000);
		return () => window.clearInterval(timer);
	}, [running, load]);
	const missing = !!state && [...state.creators, ...state.suggestions].some((creator) => !creator.avatar);
	const asked = useRef(false);
	useEffect(() => {
		if (!missing || asked.current) return;
		const timer = window.setTimeout(() => {
			asked.current = true;
			void load();
		}, 3500);
		return () => window.clearTimeout(timer);
	}, [missing, load]);
	const apply = useCallback((body: Record<string, unknown>) => {
		const next = (body.state ?? body) as State;
		if (next && Array.isArray(next.picks)) setState(next);
	}, []);
	return { state, setState, load, apply };
}

export type Discover = ReturnType<typeof useDiscover>;
