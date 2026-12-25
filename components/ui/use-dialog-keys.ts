import { useEffect, useEffectEvent, type RefObject } from "react";
import { belongsToLayoutAccent } from "@/src/core";

const FOCUSABLE = "button:not(:disabled), a[href], input:not(:disabled), textarea:not(:disabled), [tabindex='0']";

export function useDialogKeys(panelRef: RefObject<HTMLElement | null>, onEscape: () => void): void {
	const onKey = useEffectEvent((event: KeyboardEvent) => {
		if (belongsToLayoutAccent(event)) return;
		if (event.key === "Escape") {
			event.preventDefault();
			event.stopPropagation();
			onEscape();
			return;
		}
		if (event.key !== "Tab") return;
		const stops = [...(panelRef.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? [])];
		const at = stops.indexOf(document.activeElement as HTMLElement);
		const next = stops.at((at + (event.shiftKey ? -1 : 1)) % stops.length);
		event.preventDefault();
		next?.focus();
	});

	useEffect(() => {
		const before = document.activeElement;
		const panel = panelRef.current;
		(panel?.querySelector<HTMLElement>("[data-first-focus]") ?? panel?.querySelector<HTMLElement>(FOCUSABLE))?.focus();
		const listener = (event: KeyboardEvent) => onKey(event);
		document.addEventListener("keydown", listener, true);
		return () => {
			document.removeEventListener("keydown", listener, true);
			if (before instanceof HTMLElement && before.isConnected) before.focus({ preventScroll: true });
		};
	}, [panelRef]);
}
