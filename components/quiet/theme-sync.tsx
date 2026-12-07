"use client";

import { useEffect } from "react";
import { applyTheme, readThemeChoice } from "@/lib/theme";

export function ThemeSync() {
	useEffect(() => {
		const choice = readThemeChoice();
		applyTheme(choice);
		if (choice !== "system") return;
		const mq = matchMedia("(prefers-color-scheme: dark)");
		const follow = () => applyTheme("system", false);
		mq.addEventListener("change", follow);
		return () => mq.removeEventListener("change", follow);
	}, []);
	return null;
}
