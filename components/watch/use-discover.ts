"use client";

import { useCallback, useEffect, useState } from "react";
import { useServerRefresh } from "@/components/server-events";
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
		} catch {}
	}, []);
	useEffect(() => {
		if (!initial) void load();
	}, [load, initial]);

	const running = state?.refresh.running ?? false;
	const missingAvatars = !!state && [...state.creators, ...state.suggestions].some((creator) => !creator.avatar);
	useServerRefresh("activity-changed", () => void load(), { working: running, alwaysOnReconnect: missingAvatars });

	const apply = useCallback((body: Record<string, unknown>) => {
		const next = (body.state ?? body) as State;
		if (next && Array.isArray(next.picks)) setState(next);
	}, []);
	return { state, setState, load, apply };
}

export type Discover = ReturnType<typeof useDiscover>;
