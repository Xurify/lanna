"use client";

import { useEffect } from "react";

export function nextField(list: readonly HTMLElement[], active: Element | null): HTMLElement | undefined {
	if (list.length === 0) return undefined;
	const idx = active ? list.findIndex((el) => el === active || el.contains(active)) : -1;
	return list[(idx + 1) % list.length];
}

export function useFieldCycle(fields: () => readonly HTMLElement[]) {
	useEffect(() => {
		const onCycle = () => {
			const list = fields().filter((el) => el.isConnected);
			nextField(list, document.activeElement)?.focus();
		};
		window.addEventListener("lanna:kbd-cycle-fields", onCycle);
		return () => window.removeEventListener("lanna:kbd-cycle-fields", onCycle);
	}, [fields]);
}
