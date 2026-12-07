"use client";

import { useEffect } from "react";

export function KeyboardFocusMode() {
	useEffect(() => {
		const root = document.documentElement;
		const onKey = (e: KeyboardEvent) => {
			if (e.key === "Tab") root.setAttribute("data-keyboard", "");
		};
		const onPointer = () => root.removeAttribute("data-keyboard");
		window.addEventListener("keydown", onKey, true);
		window.addEventListener("pointerdown", onPointer, true);
		return () => {
			window.removeEventListener("keydown", onKey, true);
			window.removeEventListener("pointerdown", onPointer, true);
			root.removeAttribute("data-keyboard");
		};
	}, []);
	return null;
}
