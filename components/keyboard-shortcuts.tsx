"use client";

import { useEffect, useEffectEvent, useState } from "react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { isDictationActive } from "@/components/dictation-active";
import { useSettingsDialog } from "@/components/settings/settings-context";
import { actionPressed, belongsToLayoutAccent, kbdEventForAction, typingInField } from "@/src/core";

const KeyboardCheatSheet = dynamic(
	() => import("@/components/keyboard-cheat-sheet").then((module) => module.KeyboardCheatSheet),
	{ ssr: false },
);

export const ESCAPE_PRESSED = "lanna:escape";

export function KeyboardShortcuts() {
	const router = useRouter();
	const { open: openSettings } = useSettingsDialog();
	const [cheatSheetOpen, setCheatSheetOpen] = useState(false);

	const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
		if (belongsToLayoutAccent(event)) return;
		if (event.key === "Escape") {
			if (cheatSheetOpen) setCheatSheetOpen(false);
			else window.dispatchEvent(new Event(isDictationActive() ? "lanna:kbd-cancel-dictation" : ESCAPE_PRESSED));
			return;
		}
		const action = actionPressed(event);
		const modified = event.metaKey || event.ctrlKey || event.altKey;
		if (!action || (typingInField(event) && !modified)) return;
		if (action === "new-session") router.push("/chat/new");
		else if (action === "open-settings") openSettings();
		else if (action === "cheat-sheet") setCheatSheetOpen(true);
		else {
			if (action === "find") event.preventDefault();
			window.dispatchEvent(new Event(kbdEventForAction(action)));
		}
	});
	useEffect(() => {
		const listener = (event: KeyboardEvent) => onKeyDown(event);
		window.addEventListener("keydown", listener);
		return () => window.removeEventListener("keydown", listener);
	}, []);

	return cheatSheetOpen ? <KeyboardCheatSheet onClose={() => setCheatSheetOpen(false)} /> : null;
}
