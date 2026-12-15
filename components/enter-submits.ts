"use client";

// Enter on a focused button fires its click, and preventDefault on the keydown suppresses that click.
// :focus-visible matches focus that arrived from the keyboard.

import { useEffect, useRef } from "react";
import { belongsToLayoutAccent, isTypingSurface } from "@/src/core";

const OVERLAY_ROOTS = '[data-lanna-menu], [data-radix-popper-content-wrapper], [role="menu"], [role="dialog"]';

function buttonKeepsNativeEnter(el: HTMLElement): boolean {
	// matches(":focus-visible") throws in selector engines that do not support the pseudo-class.
	try {
		if (el.matches(":focus-visible")) return true;
	} catch {}
	return !!el.closest(OVERLAY_ROOTS);
}

export function useEnterSubmits(submit: () => void): void {
	const submitRef = useRef(submit);
	submitRef.current = submit;
	useEffect(() => {
		const onKey = (event: KeyboardEvent) => {
			if (belongsToLayoutAccent(event)) return;
			if (event.key !== "Enter") return;
			if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
			if (isTypingSurface(event)) return;
			const target = event.target as HTMLElement | null;
			if (target?.tagName === "BUTTON" && buttonKeepsNativeEnter(target)) return;
			event.preventDefault();
			submitRef.current();
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, []);
}
