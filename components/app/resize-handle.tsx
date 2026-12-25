import type { PointerEvent as ReactPointerEvent } from "react";
import { cn } from "@/lib/utils";

const KEY_STEPS: Record<"x" | "y", Record<string, number>> = {
	x: { ArrowRight: 16, ArrowLeft: -16 },
	y: { ArrowUp: 16, ArrowDown: -16 },
};

interface ResizeHandleProps {
	axis: "x" | "y";
	label: string;
	testid: string;
	value: number;
	min: number;
	max?: number;
	measure: () => number;
	limit: (pixels: number) => number;
	onResize: (pixels: number) => void;
	onSettle: (pixels: number) => void;
	onReset: () => void;
	className: string;
}

export function ResizeHandle(props: ResizeHandleProps) {
	const { axis, label, testid, value, min, max, measure, limit, onResize, onSettle, onReset, className } = props;
	const horizontal = axis === "x";

	const drag = (press: ReactPointerEvent<HTMLDivElement>) => {
		if (press.button !== 0) return;
		press.preventDefault();
		const handle = press.currentTarget;
		const startSize = measure();
		const startPoint = horizontal ? press.clientX : -press.clientY;
		let size = startSize;
		const follow = (move: PointerEvent) => {
			size = limit(startSize + (horizontal ? move.clientX : -move.clientY) - startPoint);
			onResize(size);
		};
		// Pointer capture sends every later move and the release to the handle, even outside the window.
		handle.setPointerCapture(press.pointerId);
		handle.addEventListener("pointermove", follow);
		document.documentElement.dataset.sidebarResizing = axis;
		handle.addEventListener(
			"lostpointercapture",
			() => {
				handle.removeEventListener("pointermove", follow);
				delete document.documentElement.dataset.sidebarResizing;
				onSettle(size);
			},
			{ once: true },
		);
	};

	return (
		<div
			role="separator"
			aria-orientation={horizontal ? "vertical" : "horizontal"}
			aria-label={label}
			aria-valuemin={min}
			aria-valuemax={max}
			aria-valuenow={value || undefined}
			tabIndex={0}
			data-testid={testid}
			onPointerDown={drag}
			onDoubleClick={onReset}
			onKeyDown={(event) => {
				const step = KEY_STEPS[axis][event.key];
				if (step === undefined) return;
				event.preventDefault();
				const size = limit(measure() + step);
				onResize(size);
				onSettle(size);
			}}
			className={cn(
				"lanna-no-drag absolute z-10 touch-none transition-colors hover:bg-teal/30 focus-visible:bg-teal/40 focus-visible:outline-none active:bg-teal/50",
				horizontal ? "cursor-col-resize" : "cursor-row-resize",
				className,
			)}
		/>
	);
}
