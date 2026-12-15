"use client";

import * as React from "react";
import { createPortal } from "react-dom";
import { Slot } from "@/components/ui/slot";
import { cn } from "@/lib/utils";

const TOOLTIP_DELAY_MS = 500;

interface TooltipContextValue {
	open: boolean;
	delayDuration: number;
	disableHoverableContent: boolean;
	triggerRef: React.RefObject<HTMLElement | null>;
	contentId: string;
	scheduleOpen: () => void;
	openNow: () => void;
	scheduleClose: () => void;
	closeNow: () => void;
	cancelClose: () => void;
}

const TooltipProviderContext = React.createContext<{ delayDuration: number }>({
	delayDuration: TOOLTIP_DELAY_MS,
});

const TooltipContext = React.createContext<TooltipContextValue | null>(null);

function TooltipProvider({
	delayDuration = TOOLTIP_DELAY_MS,
	children,
}: {
	delayDuration?: number;
	children: React.ReactNode;
}) {
	return <TooltipProviderContext.Provider value={{ delayDuration }}>{children}</TooltipProviderContext.Provider>;
}

function Tooltip({
	disableHoverableContent = true,
	delayDuration: delayOverride,
	children,
}: {
	disableHoverableContent?: boolean;
	delayDuration?: number;
	children: React.ReactNode;
}) {
	const provider = React.useContext(TooltipProviderContext);
	const delayDuration = delayOverride ?? provider.delayDuration;
	const [open, setOpen] = React.useState(false);
	const triggerRef = React.useRef<HTMLElement | null>(null);
	const openTimerRef = React.useRef<number | undefined>(undefined);
	const closeTimerRef = React.useRef<number | undefined>(undefined);
	const contentId = React.useId();

	const clearTimers = React.useCallback(() => {
		window.clearTimeout(openTimerRef.current);
		window.clearTimeout(closeTimerRef.current);
	}, []);

	const scheduleOpen = React.useCallback(() => {
		window.clearTimeout(closeTimerRef.current);
		window.clearTimeout(openTimerRef.current);
		openTimerRef.current = window.setTimeout(() => setOpen(true), delayDuration);
	}, [delayDuration]);

	const openNow = React.useCallback(() => {
		clearTimers();
		setOpen(true);
	}, [clearTimers]);

	const closeNow = React.useCallback(() => {
		clearTimers();
		setOpen(false);
	}, [clearTimers]);

	const scheduleClose = React.useCallback(() => {
		window.clearTimeout(openTimerRef.current);
		if (disableHoverableContent) {
			setOpen(false);
			return;
		}
		window.clearTimeout(closeTimerRef.current);
		closeTimerRef.current = window.setTimeout(() => setOpen(false), 120);
	}, [disableHoverableContent]);

	const cancelClose = React.useCallback(() => {
		window.clearTimeout(closeTimerRef.current);
	}, []);

	React.useEffect(() => clearTimers, [clearTimers]);

	React.useEffect(() => {
		if (!open) return;
		const onKeyDown = (event: KeyboardEvent) => {
			if (event.key === "Escape") closeNow();
		};
		const onScroll = () => closeNow();
		window.addEventListener("keydown", onKeyDown);
		window.addEventListener("scroll", onScroll, true);
		return () => {
			window.removeEventListener("keydown", onKeyDown);
			window.removeEventListener("scroll", onScroll, true);
		};
	}, [open, closeNow]);

	const value = React.useMemo<TooltipContextValue>(
		() => ({
			open,
			delayDuration,
			disableHoverableContent,
			triggerRef,
			contentId,
			scheduleOpen,
			openNow,
			scheduleClose,
			closeNow,
			cancelClose,
		}),
		[
			open,
			delayDuration,
			disableHoverableContent,
			contentId,
			scheduleOpen,
			openNow,
			scheduleClose,
			closeNow,
			cancelClose,
		],
	);

	return <TooltipContext.Provider value={value}>{children}</TooltipContext.Provider>;
}

function TooltipTrigger({
	asChild = false,
	children,
	...props
}: React.HTMLAttributes<HTMLElement> & { asChild?: boolean }) {
	const context = React.useContext(TooltipContext);
	if (!context) return <>{children}</>;

	const triggerProps: React.HTMLAttributes<HTMLElement> & { ref: React.Ref<HTMLElement> } = {
		...props,
		ref: context.triggerRef,
		"aria-describedby": context.open ? context.contentId : props["aria-describedby"],
		onPointerEnter: (event) => {
			props.onPointerEnter?.(event);
			if (event.pointerType === "touch") return;
			context.scheduleOpen();
		},
		onPointerLeave: (event) => {
			props.onPointerLeave?.(event);
			context.scheduleClose();
		},
		onPointerDown: (event) => {
			props.onPointerDown?.(event);
			context.closeNow();
		},
		onFocus: (event) => {
			props.onFocus?.(event);
			if (event.currentTarget.matches?.(":focus-visible")) context.openNow();
		},
		onBlur: (event) => {
			props.onBlur?.(event);
			context.closeNow();
		},
	};

	if (asChild) {
		return <Slot {...triggerProps}>{children}</Slot>;
	}
	return <span {...triggerProps}>{children}</span>;
}

type Side = "top" | "bottom" | "left" | "right";
type Align = "start" | "center" | "end";

function positionTooltip(
	triggerRect: DOMRect,
	contentRect: DOMRect,
	side: Side,
	align: Align,
	sideOffset: number,
	collisionPadding: number,
): { top: number; left: number } {
	const vw = window.innerWidth;
	const vh = window.innerHeight;
	let actualSide = side;

	if (side === "top" && triggerRect.top - sideOffset - contentRect.height < collisionPadding) actualSide = "bottom";
	else if (side === "bottom" && triggerRect.bottom + sideOffset + contentRect.height > vh - collisionPadding)
		actualSide = "top";
	else if (side === "left" && triggerRect.left - sideOffset - contentRect.width < collisionPadding)
		actualSide = "right";
	else if (side === "right" && triggerRect.right + sideOffset + contentRect.width > vw - collisionPadding)
		actualSide = "left";

	let top = 0;
	let left = 0;
	if (actualSide === "top" || actualSide === "bottom") {
		top = actualSide === "top" ? triggerRect.top - contentRect.height - sideOffset : triggerRect.bottom + sideOffset;
		left =
			align === "start"
				? triggerRect.left
				: align === "end"
					? triggerRect.right - contentRect.width
					: triggerRect.left + (triggerRect.width - contentRect.width) / 2;
	} else {
		left = actualSide === "left" ? triggerRect.left - contentRect.width - sideOffset : triggerRect.right + sideOffset;
		top =
			align === "start"
				? triggerRect.top
				: align === "end"
					? triggerRect.bottom - contentRect.height
					: triggerRect.top + (triggerRect.height - contentRect.height) / 2;
	}

	left = Math.max(collisionPadding, Math.min(vw - collisionPadding - contentRect.width, left));
	top = Math.max(collisionPadding, Math.min(vh - collisionPadding - contentRect.height, top));
	return { top, left };
}

function TooltipContent({
	className,
	side = "top",
	align = "center",
	sideOffset = 6,
	collisionPadding = 12,
	children,
	style,
	...props
}: React.HTMLAttributes<HTMLDivElement> & {
	side?: Side;
	align?: Align;
	sideOffset?: number;
	collisionPadding?: number;
}) {
	const context = React.useContext(TooltipContext);
	const contentRef = React.useRef<HTMLDivElement | null>(null);
	const [coords, setCoords] = React.useState<{ top: number; left: number } | null>(null);

	React.useLayoutEffect(() => {
		if (!context?.open) {
			setCoords(null);
			return;
		}
		const trigger = context.triggerRef.current;
		const content = contentRef.current;
		if (!trigger || !content) return;
		setCoords(
			positionTooltip(
				trigger.getBoundingClientRect(),
				content.getBoundingClientRect(),
				side,
				align,
				sideOffset,
				collisionPadding,
			),
		);
	}, [context?.open, context?.triggerRef, side, align, sideOffset, collisionPadding, children]);

	if (!context?.open || typeof document === "undefined") return null;

	return createPortal(
		<div
			ref={contentRef}
			id={context.contentId}
			role="tooltip"
			data-slot="tooltip-content"
			data-side={side}
			onPointerEnter={context.disableHoverableContent ? undefined : context.cancelClose}
			onPointerLeave={context.disableHoverableContent ? undefined : context.scheduleClose}
			style={{
				position: "fixed",
				top: coords?.top ?? -9999,
				left: coords?.left ?? -9999,
				visibility: coords ? "visible" : "hidden",
				...style,
			}}
			className={cn(
				"z-50 w-fit lanna-tooltip-in rounded-md bg-card px-2 py-1 text-[11.5px] text-ink-2 shadow-raise-hi text-balance",
				context.disableHoverableContent && "pointer-events-none",
				className,
			)}
			{...props}
		>
			{children}
		</div>,
		document.body,
	);
}

export { Tooltip, TooltipTrigger, TooltipContent, TooltipProvider };
