"use client";

import dynamic from "next/dynamic";
import { createContext, useCallback, useEffect, useState } from "react";

interface JumpApi {
	open: (letters?: boolean) => void;
}

const JumpContext = createContext<JumpApi>({ open: () => {} });

const JumpPalette = dynamic(() => import("@/components/quiet/jump-palette").then((module) => module.JumpPalette), {
	ssr: false,
});

export function JumpProvider({ children }: { children: React.ReactNode }) {
	const [shown, setShown] = useState(false);
	const [letters, setLetters] = useState(false);
	const open = useCallback((withLetters = false) => {
		setLetters(withLetters);
		setShown(true);
	}, []);

	useEffect(() => {
		const onKeyDown = (event: KeyboardEvent) => {
			if ((event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === "k") {
				event.preventDefault();
				setLetters(false);
				setShown((wasShown) => !wasShown);
			}
		};
		window.addEventListener("keydown", onKeyDown);
		return () => window.removeEventListener("keydown", onKeyDown);
	}, []);

	return (
		<JumpContext.Provider value={{ open }}>
			{children}
			{shown && <JumpPalette letters={letters} onClose={() => setShown(false)} />}
		</JumpContext.Provider>
	);
}
