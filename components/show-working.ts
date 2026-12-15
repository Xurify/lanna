"use client";

import { useSyncExternalStore } from "react";

const KEY = "lanna-show-working";
const listeners = new Set<() => void>();

function read(): boolean {
	try {
		return localStorage.getItem(KEY) === "1";
	} catch {
		return false;
	}
}

export function setShowWorking(on: boolean): void {
	try {
		localStorage.setItem(KEY, on ? "1" : "0");
	} catch {}
	for (const l of listeners) l();
}

export function useShowWorking(): boolean {
	return useSyncExternalStore(
		(cb) => {
			listeners.add(cb);
			return () => listeners.delete(cb);
		},
		read,
		() => false,
	);
}

export const WORKING_TOOLS = new Set(["read", "ls", "find", "grep"]);
