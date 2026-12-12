"use client";

import { useSyncExternalStore } from "react";

const KEY = "lanna-hidden-languages";
const NONE: readonly string[] = [];
const listeners = new Set<() => void>();
let cached: { raw: string | null; ids: readonly string[] } = { raw: null, ids: NONE };

export function readHiddenLanguages(): readonly string[] {
	let raw: string | null;
	try {
		raw = localStorage.getItem(KEY);
	} catch {
		return NONE;
	}
	if (raw === cached.raw) return cached.ids;
	let ids: readonly string[] = NONE;
	try {
		const parsed: unknown = raw ? JSON.parse(raw) : [];
		if (Array.isArray(parsed)) ids = parsed.filter((id): id is string => typeof id === "string");
	} catch {
		ids = NONE;
	}
	cached = { raw, ids };
	return ids;
}

export function setLanguageHidden(id: string, hidden: boolean): void {
	const rest = readHiddenLanguages().filter((other) => other !== id);
	try {
		localStorage.setItem(KEY, JSON.stringify(hidden ? [...rest, id] : rest));
	} catch {
		return;
	}
	for (const l of listeners) l();
}

export function deviceLanguageQuery(params: Record<string, string>, hidden = readHiddenLanguages()): URLSearchParams {
	const query = new URLSearchParams(params);
	for (const id of hidden) query.append("hidden", id);
	return query;
}

export function subscribeHiddenLanguages(cb: () => void): () => void {
	listeners.add(cb);
	const onStorage = (event: StorageEvent) => {
		if (event.key === KEY || event.key === null) cb();
	};
	window.addEventListener("storage", onStorage);
	return () => {
		listeners.delete(cb);
		window.removeEventListener("storage", onStorage);
	};
}

export function useHiddenLanguages(): readonly string[] {
	return useSyncExternalStore(subscribeHiddenLanguages, readHiddenLanguages, () => NONE);
}

export function shownLanguages<T extends { id: string }>(
	profiles: readonly T[],
	active: string,
	hidden: readonly string[],
): T[] {
	return profiles.filter((p) => p.id === active || !hidden.includes(p.id));
}

export function shownDay<
	D extends { minutes: number; practiced: number; languages: L[] },
	L extends { id: string; running: boolean; minutes: number; practiced: number },
>(day: D, hidden: readonly string[]): D {
	if (!day.languages.some((l) => !l.running && hidden.includes(l.id))) return day;
	const languages = day.languages.filter((l) => l.running || !hidden.includes(l.id));
	return {
		...day,
		languages,
		minutes: languages.reduce((n, l) => n + l.minutes, 0),
		practiced: languages.reduce((n, l) => n + l.practiced, 0),
	};
}
