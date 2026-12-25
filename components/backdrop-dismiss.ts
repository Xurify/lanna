import { useRef, type MouseEvent, type PointerEvent } from "react";

// A drag that starts inside a dialog and ends on the backdrop still fires a click on the backdrop.
export function useBackdropDismiss(onDismiss: () => void) {
	const press = useRef<"none" | "down" | "complete">("none");
	const onBackdrop = (event: MouseEvent) => event.button === 0 && event.target === event.currentTarget;
	return {
		onPointerDown: (event: PointerEvent) => {
			press.current = onBackdrop(event) ? "down" : "none";
			// Touch and pen send every later event to the element that was pressed until the capture is released.
			if (onBackdrop(event) && event.currentTarget.hasPointerCapture(event.pointerId)) {
				event.currentTarget.releasePointerCapture(event.pointerId);
			}
		},
		onPointerUp: (event: PointerEvent) => {
			press.current = press.current === "down" && onBackdrop(event) ? "complete" : "none";
		},
		onClick: (event: MouseEvent) => {
			const complete = press.current === "complete" && onBackdrop(event);
			press.current = "none";
			if (complete) onDismiss();
		},
	};
}
