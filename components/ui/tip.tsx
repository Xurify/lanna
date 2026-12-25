"use client";

import {
	cloneElement,
	useEffect,
	useEffectEvent,
	useId,
	useLayoutEffect,
	useRef,
	useState,
	type ReactElement,
	type ReactNode,
	type RefObject,
} from "react";
import { createPortal } from "react-dom";
import { placeTip, type TipAlign, type TipSide } from "@/components/ui/tip-place";
import { cn } from "@/lib/utils";

const LABEL_DELAY_MS = 500;
const NOTE_DELAY_MS = 150;
const REACH_NOTE_MS = 120;

interface TipProps {
	tip: ReactNode;
	note?: boolean;
	side?: TipSide;
	align?: TipAlign;
	className?: string;
	children: ReactElement<{ "aria-describedby"?: string }>;
}

export function Tip({ tip, note = false, side = "top", align = "center", className, children }: TipProps) {
	const [open, setOpen] = useState(false);
	const anchor = useRef<HTMLSpanElement>(null);
	const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
	const id = useId();

	const show = (shown: boolean, after = 0) => {
		clearTimeout(timer.current);
		if (after === 0) setOpen(shown);
		else timer.current = setTimeout(() => setOpen(shown), after);
	};
	useEffect(() => () => clearTimeout(timer.current), []);

	return (
		<span
			ref={anchor}
			className="contents"
			onPointerEnter={(event) => {
				if (event.pointerType !== "touch") show(true, note ? NOTE_DELAY_MS : LABEL_DELAY_MS);
			}}
			onPointerLeave={() => show(false, note ? REACH_NOTE_MS : 0)}
			onPointerDown={() => show(false)}
			onFocus={(event) => {
				if (event.target.matches(":focus-visible")) show(true);
			}}
			onBlur={() => show(false)}
		>
			{open ? cloneElement(children, { "aria-describedby": id }) : children}
			{open && (
				<TipBox id={id} anchor={anchor} side={side} align={align} onClose={() => show(false)}>
					<div
						className={cn(
							"lanna-tooltip-in",
							note
								? "rounded-xl bg-popover p-3 text-start text-xs shadow-raise-hi"
								: "pointer-events-none rounded-md bg-card px-2 py-1 text-xs text-balance text-ink-2 shadow-raise-hi",
							className,
						)}
					>
						{tip}
					</div>
				</TipBox>
			)}
		</span>
	);
}

interface TipBoxProps {
	id: string;
	anchor: RefObject<HTMLElement | null>;
	side: TipSide;
	align: TipAlign;
	onClose: () => void;
	children: ReactNode;
}

function TipBox({ id, anchor, side, align, onClose, children }: TipBoxProps) {
	const box = useRef<HTMLDivElement>(null);
	const [place, setPlace] = useState<{ top: number; left: number } | null>(null);

	useLayoutEffect(() => {
		// The wrapper is display: contents, so only its child has a box to measure.
		const around = anchor.current?.firstElementChild?.getBoundingClientRect();
		if (!box.current || !around) return;
		const viewport = { width: window.innerWidth, height: window.innerHeight };
		setPlace(placeTip(around, box.current.getBoundingClientRect(), viewport, side, align));
	}, [anchor, side, align]);

	const close = useEffectEvent(onClose);
	useEffect(() => {
		const onKeyDown = (event: KeyboardEvent) => {
			if (event.key === "Escape") close();
		};
		const onScroll = () => close();
		window.addEventListener("keydown", onKeyDown);
		// Scroll events do not bubble; the capture phase hears every scrolling container.
		window.addEventListener("scroll", onScroll, true);
		return () => {
			window.removeEventListener("keydown", onKeyDown);
			window.removeEventListener("scroll", onScroll, true);
		};
	}, []);

	return createPortal(
		<div
			ref={box}
			id={id}
			role="tooltip"
			className={cn("fixed z-70 w-fit max-w-[calc(100vw-1.5rem)]", !place && "invisible")}
			style={place ?? { top: 0, left: 0 }}
		>
			{children}
		</div>,
		document.body,
	);
}
