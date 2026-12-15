"use client";

// A click from Enter or Space on a button has detail 0; a pointer click has detail 1 or more.

export function blurAfterPointerClick(e: { detail: number; currentTarget: EventTarget | null }): void {
	if (e.detail === 0) return;
	const el = e.currentTarget as { blur?: unknown } | null;
	if (el && typeof el.blur === "function") (el.blur as () => void).call(el);
}
