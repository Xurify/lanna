"use client";

import {
	useEffect,
	useEffectEvent,
	useLayoutEffect,
	useRef,
	useState,
	type KeyboardEvent as ReactKeyboardEvent,
	type ReactNode,
	type RefObject,
} from "react";
import { createPortal } from "react-dom";
import { belongsToLayoutAccent } from "@/src/core";

const ANCHOR_GAP = 4;
const SCREEN_MARGIN = 8;
const SCREEN_SHARE = 0.6;
const LEAST_HEIGHT = 96;
const LEAST_MATCHED_WIDTH = 200;

export const MENU_OPEN_EVENT = "lanna:menu-open";
export const MENU_CLOSE_EVENT = "lanna:menu-close";

type MenuSide = "up" | "down";
export type MenuAlign = "left" | "right";

type Edges = Pick<DOMRect, "top" | "bottom" | "left" | "right">;

interface MenuPlacement {
	side: MenuSide;
	style: Record<string, string | number>;
	maxHeight: number;
}

export function computeMenuPlacement(
	anchor: Edges,
	viewport: { width: number; height: number },
	contentHeight: number,
	contentWidth: number,
	preferredSide: MenuSide,
	align: MenuAlign,
): MenuPlacement {
	const room = {
		down: viewport.height - anchor.bottom - ANCHOR_GAP - SCREEN_MARGIN,
		up: anchor.top - ANCHOR_GAP - SCREEN_MARGIN,
	};
	const otherSide = preferredSide === "down" ? "up" : "down";
	const flips = contentHeight > room[preferredSide] && room[otherSide] > room[preferredSide];
	const side = flips ? otherSide : preferredSide;
	const farthest = viewport.width - SCREEN_MARGIN - contentWidth;
	const inset = align === "right" ? viewport.width - anchor.right : anchor.left;
	return {
		side,
		style: {
			[align]: Math.max(SCREEN_MARGIN, Math.min(inset, farthest)),
			...(side === "down"
				? { top: anchor.bottom + ANCHOR_GAP }
				: { bottom: viewport.height - anchor.top + ANCHOR_GAP }),
		},
		maxHeight: Math.max(LEAST_HEIGHT, Math.min(SCREEN_SHARE * viewport.height, room[side])),
	};
}

const OPENS_FROM = {
	"down-left": "origin-top-left",
	"down-right": "origin-top-right",
	"up-left": "origin-bottom-left",
	"up-right": "origin-bottom-right",
} as const;

interface MenuShellProps {
	anchorRef?: RefObject<HTMLElement | null>;
	anchorTestid?: string;
	testid: string;
	preferredSide: MenuSide;
	align?: MenuAlign;
	matchAnchorWidth?: boolean;
	menuClass: string;
	onDismiss?: () => void;
	children: ReactNode;
}

export function MenuShell({
	anchorRef,
	anchorTestid,
	testid,
	preferredSide,
	align = "right",
	matchAnchorWidth = false,
	menuClass,
	onDismiss,
	children,
}: MenuShellProps) {
	const menuRef = useRef<HTMLDivElement>(null);
	const [placement, setPlacement] = useState<MenuPlacement | null>(null);
	const placed = placement !== null;

	const anchorElement = useEffectEvent(
		() => anchorRef?.current ?? document.querySelector<HTMLElement>(`[data-testid="${anchorTestid}"]`),
	);
	const place = useEffectEvent(() => {
		const menu = menuRef.current;
		const anchor = anchorElement()?.getBoundingClientRect();
		if (!menu || !anchor) return;
		const width = matchAnchorWidth ? Math.max(anchor.width, LEAST_MATCHED_WIDTH) : menu.offsetWidth;
		const viewport = { width: window.innerWidth, height: window.innerHeight };
		const next = computeMenuPlacement(anchor, viewport, menu.scrollHeight, width, preferredSide, align);
		setPlacement(matchAnchorWidth ? { ...next, style: { ...next.style, width } } : next);
	});
	useLayoutEffect(() => {
		let frame = 0;
		const follow = () => {
			cancelAnimationFrame(frame);
			frame = requestAnimationFrame(() => place());
		};
		place();
		// Scroll events do not bubble; the capture phase hears every scrolling container.
		window.addEventListener("scroll", follow, true);
		window.addEventListener("resize", follow);
		return () => {
			cancelAnimationFrame(frame);
			window.removeEventListener("scroll", follow, true);
			window.removeEventListener("resize", follow);
		};
	}, []);

	useEffect(() => {
		window.dispatchEvent(new CustomEvent(MENU_OPEN_EVENT));
		return () => void window.dispatchEvent(new CustomEvent(MENU_CLOSE_EVENT));
	}, []);

	useEffect(() => {
		if (placed) (menuRef.current?.querySelector("input") ?? menuRef.current)?.focus();
	}, [placed]);

	const pressedOutside = useEffectEvent((event: PointerEvent) => {
		const target = event.target as Node;
		if (menuRef.current?.contains(target) || anchorElement()?.contains(target)) return;
		onDismiss?.();
	});
	const escaped = useEffectEvent((event: KeyboardEvent) => {
		if (event.key !== "Escape" || belongsToLayoutAccent(event)) return;
		event.preventDefault();
		event.stopImmediatePropagation();
		onDismiss?.();
		anchorElement()?.focus();
	});
	const dismissable = onDismiss !== undefined;
	useEffect(() => {
		if (!dismissable) return;
		const onPointerDown = (event: PointerEvent) => pressedOutside(event);
		const onKeyDown = (event: KeyboardEvent) => escaped(event);
		document.addEventListener("pointerdown", onPointerDown);
		document.addEventListener("keydown", onKeyDown, true);
		return () => {
			document.removeEventListener("pointerdown", onPointerDown);
			document.removeEventListener("keydown", onKeyDown, true);
		};
	}, [dismissable]);

	return createPortal(
		<div
			ref={menuRef}
			data-testid={testid}
			data-lanna-menu=""
			tabIndex={-1}
			onKeyDown={moveBetweenItems}
			style={
				placement
					? { position: "fixed", zIndex: 60, overflowY: "auto", maxHeight: placement.maxHeight, ...placement.style }
					: { position: "fixed", top: 0, left: 0, visibility: "hidden" }
			}
			className={`${menuClass} outline-none ${placement ? `lanna-menu-in ${OPENS_FROM[`${placement.side}-${align}`]}` : ""}`}
		>
			{children}
		</div>,
		document.body,
	);
}

function moveBetweenItems(event: ReactKeyboardEvent<HTMLDivElement>) {
	if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) return;
	const items = [...event.currentTarget.querySelectorAll<HTMLElement>("button:enabled")];
	const current = items.indexOf(document.activeElement as HTMLElement);
	const destination = {
		ArrowDown: (current + 1) % items.length,
		ArrowUp: (Math.max(current, 0) - 1 + items.length) % items.length,
		Home: 0,
		End: items.length - 1,
	}[event.key];
	if (destination === undefined || items.length === 0) return;
	event.preventDefault();
	items[destination]?.focus();
}
