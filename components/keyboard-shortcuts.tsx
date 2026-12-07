"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { actionForBinding, belongsToLayoutAccent, eventBinding, isTypingSurface, kbdEventForAction } from "@/src/core";
import { isDictationActive } from "@/components/dictation-active";
import { useSettingsDialog } from "@/components/settings/settings-context";

const KeyboardCheatSheet = dynamic(
	() => import("@/components/keyboard-cheat-sheet").then((module) => module.KeyboardCheatSheet),
	{ ssr: false },
);

export function KeyboardShortcuts() {
	const router = useRouter();
	const [cheatOpen, setCheatOpen] = useState(false);
	const { open: openSettings } = useSettingsDialog();

	const handlersRef = useRef<{
		router: ReturnType<typeof useRouter>;
		setCheatOpen: (value: boolean) => void;
		openSettings: () => void;
	}>({ router, setCheatOpen, openSettings });
	handlersRef.current = { router, setCheatOpen, openSettings };

	useEffect(() => {
		const onKeyDown = (event: KeyboardEvent) => {
			if (belongsToLayoutAccent(event)) return;
			if (event.key === "Tab") {
				if (document.querySelector("[data-task-end]")) return;
				event.preventDefault();
				if (event.shiftKey) window.dispatchEvent(new CustomEvent("lanna:kbd-cycle-thinking"));
				else if (!event.metaKey && !event.ctrlKey && !event.altKey)
					window.dispatchEvent(new CustomEvent("lanna:kbd-cycle-fields"));
				return;
			}

			if (event.key === "Escape") {
				if (cheatOpen) {
					setCheatOpen(false);
					event.preventDefault();
					return;
				}
				if (isDictationActive()) {
					event.preventDefault();
					window.dispatchEvent(new CustomEvent("lanna:kbd-cancel-dictation"));
					return;
				}
				window.dispatchEvent(new CustomEvent("lanna:kbd-abort-turn"));
				return;
			}

			const action = actionForBinding(eventBinding(event));
			if (!action) return;

			if (isTypingSurface(event) && !(event.metaKey || event.ctrlKey || event.altKey)) return;

			switch (action) {
				case "new-session":
					handlersRef.current.router.push("/chat/new");
					break;
				case "open-settings":
					handlersRef.current.openSettings();
					break;
				case "cheat-sheet":
					handlersRef.current.setCheatOpen(true);
					break;
				case "find":
					event.preventDefault();
					window.dispatchEvent(new CustomEvent(kbdEventForAction(action)));
					break;
				default:
					window.dispatchEvent(new CustomEvent(kbdEventForAction(action)));
			}
		};
		window.addEventListener("keydown", onKeyDown);
		return () => window.removeEventListener("keydown", onKeyDown);
	}, [cheatOpen]);

	return cheatOpen ? <KeyboardCheatSheet onClose={() => setCheatOpen(false)} /> : null;
}
