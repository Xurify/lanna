import { useCallback, useEffect, useState } from "react";
import { ESCAPE_PRESSED } from "@/components/keyboard-shortcuts";

export function useEscapeToStop(canStop: boolean) {
	const [wanted, setWanted] = useState(false);
	useEffect(() => {
		if (!canStop) return;
		const ask = () => setWanted(true);
		window.addEventListener(ESCAPE_PRESSED, ask);
		return () => {
			window.removeEventListener(ESCAPE_PRESSED, ask);
			setWanted(false);
		};
	}, [canStop]);
	return { asking: wanted && canStop, close: useCallback(() => setWanted(false), []) };
}
