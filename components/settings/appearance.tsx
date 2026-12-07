"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { AppearanceSettings } from "@/src/core";
import { appearanceVars, resolveAppearance, staleVarNames } from "@/lib/appearance-vars";
import { sharedJson } from "@/lib/shared-fetch";

interface AppearanceContextValue {
	appearance: ReturnType<typeof resolveAppearance>;
	onAppearanceChange: (delta: AppearanceSettings | undefined) => void;
}

const AppearanceContext = createContext<AppearanceContextValue>({
	appearance: resolveAppearance(undefined),
	onAppearanceChange: () => {},
});

export function useAppearance() {
	return useContext(AppearanceContext);
}

export function AppearanceProvider({
	children,
	initialDelta,
	initialLoaded = false,
}: {
	children: React.ReactNode;
	initialDelta?: AppearanceSettings;
	initialLoaded?: boolean;
}) {
	const [delta, setDelta] = useState<AppearanceSettings | undefined>(initialDelta);
	const appliedRef = useRef<string>(JSON.stringify(appearanceVars(resolveAppearance(initialDelta))));

	const vars = useMemo(() => appearanceVars(resolveAppearance(delta)), [delta]);
	const key = useMemo(() => JSON.stringify(vars), [vars]);
	const appliedNamesRef = useRef<Set<string>>(new Set(Object.keys(appearanceVars(resolveAppearance(initialDelta)))));
	useEffect(() => {
		if (appliedRef.current === key) return;
		appliedRef.current = key;
		const root = document.documentElement;
		for (const name of staleVarNames([...appliedNamesRef.current], vars)) {
			root.style.removeProperty(name);
			appliedNamesRef.current.delete(name);
		}
		for (const [name, value] of Object.entries(vars)) {
			root.style.setProperty(name, value);
			appliedNamesRef.current.add(name);
		}
	}, [key, vars]);

	useEffect(() => {
		if (initialLoaded) return;
		let alive = true;
		sharedJson<{ settings?: Record<string, unknown> }>("/api/settings")
			.then((body) => {
				if (!alive) return;
				const appearance = body.settings?.appearance;
				setDelta(appearance && typeof appearance === "object" ? (appearance as AppearanceSettings) : undefined);
			})
			.catch(() => {});
		return () => {
			alive = false;
		};
	}, [initialLoaded]);

	const onAppearanceChange = useCallback((next: AppearanceSettings | undefined) => {
		setDelta(next);
	}, []);

	const value = useMemo(
		() => ({ appearance: resolveAppearance(delta), onAppearanceChange }),
		[delta, onAppearanceChange],
	);
	return <AppearanceContext.Provider value={value}>{children}</AppearanceContext.Provider>;
}
