"use client";
import {
	CHATS_HEIGHT_COOKIE,
	CHATS_MIN_HEIGHT,
	SIDEBAR_MAX,
	SIDEBAR_MIN,
	SIDEBAR_WIDTH_COOKIE,
	clampChatsHeight,
	clampSidebarWidth,
} from "@/lib/sidebar-size";

export function chatsMinHeight(px: number): string {
	return `max(${CHATS_MIN_HEIGHT}px, min(${px}px, 100% - 10rem))`;
}

const NAV_FLOOR = 48;

function saveChatsHeight(px: number) {
	document.cookie = px
		? `${CHATS_HEIGHT_COOKIE}=${clampChatsHeight(px)}; path=/; max-age=31536000; samesite=lax`
		: `${CHATS_HEIGHT_COOKIE}=; path=/; max-age=0; samesite=lax`;
}

/** The drag edge on the chats section's top border: drag up for a taller list, down to give the room back, double-click to return to the default, arrow keys for 16 px steps. */
export function ChatsResizer({
	sectionRef,
	navRef,
	height,
	setHeight,
}: {
	sectionRef: React.RefObject<HTMLElement | null>;
	navRef: React.RefObject<HTMLElement | null>;
	height: number;
	setHeight: (px: number) => void;
}) {
	const tallest = () => {
		const section = sectionRef.current?.getBoundingClientRect().height ?? 0;
		return section + Math.max(0, (navRef.current?.clientHeight ?? 0) - NAV_FLOOR);
	};
	const current = () => Math.round(sectionRef.current?.getBoundingClientRect().height ?? height);
	const start = (e: React.PointerEvent<HTMLDivElement>) => {
		if (e.button !== 0) return;
		e.preventDefault();
		const y0 = e.clientY;
		const h0 = current();
		const max = tallest();
		let last = h0;
		const move = (ev: PointerEvent) => {
			last = Math.max(CHATS_MIN_HEIGHT, Math.min(max, h0 + y0 - ev.clientY));
			setHeight(last);
		};
		const end = () => {
			window.removeEventListener("pointermove", move);
			window.removeEventListener("pointerup", end);
			window.removeEventListener("pointercancel", end);
			saveChatsHeight(last);
		};
		window.addEventListener("pointermove", move);
		window.addEventListener("pointerup", end);
		window.addEventListener("pointercancel", end);
	};
	return (
		<div
			role="separator"
			aria-orientation="horizontal"
			aria-label="Chats height"
			aria-valuemin={CHATS_MIN_HEIGHT}
			aria-valuenow={height || undefined}
			tabIndex={0}
			data-testid="chats-resizer"
			onPointerDown={start}
			onDoubleClick={() => {
				setHeight(0);
				saveChatsHeight(0);
			}}
			onKeyDown={(e) => {
				if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
				e.preventDefault();
				const next = Math.max(CHATS_MIN_HEIGHT, Math.min(tallest(), current() + (e.key === "ArrowUp" ? 16 : -16)));
				setHeight(next);
				saveChatsHeight(next);
			}}
			className="lanna-no-drag absolute inset-x-0 -top-[4px] z-10 h-[7px] cursor-row-resize touch-none rounded-full transition-colors hover:bg-teal/30 focus-visible:bg-teal/40 focus-visible:outline-none active:bg-teal/50"
		/>
	);
}

/** The drag edge on the sidebar's right side: drag to change the width between SIDEBAR_MIN and SIDEBAR_MAX, double-click for the widest, arrow keys for 16 px steps. The width is saved when the drag ends. */
export function SidebarResizer({ width, setWidth }: { width: number; setWidth: (px: number) => void }) {
	const save = (px: number) => {
		document.cookie = `${SIDEBAR_WIDTH_COOKIE}=${clampSidebarWidth(px)}; path=/; max-age=31536000; samesite=lax`;
	};
	const start = (e: React.PointerEvent<HTMLDivElement>) => {
		if (e.button !== 0) return;
		e.preventDefault();
		const x0 = e.clientX;
		const w0 = width;
		let last = w0;
		// Without the width transition the edge follows the pointer at once.
		document.documentElement.dataset.sidebarResizing = "1";
		const move = (ev: PointerEvent) => {
			last = clampSidebarWidth(w0 + ev.clientX - x0);
			setWidth(last);
		};
		const end = () => {
			window.removeEventListener("pointermove", move);
			window.removeEventListener("pointerup", end);
			window.removeEventListener("pointercancel", end);
			delete document.documentElement.dataset.sidebarResizing;
			save(last);
		};
		window.addEventListener("pointermove", move);
		window.addEventListener("pointerup", end);
		window.addEventListener("pointercancel", end);
	};
	return (
		<div
			role="separator"
			aria-orientation="vertical"
			aria-label="Sidebar width"
			aria-valuemin={SIDEBAR_MIN}
			aria-valuemax={SIDEBAR_MAX}
			aria-valuenow={width}
			tabIndex={0}
			data-testid="sidebar-resizer"
			onPointerDown={start}
			onDoubleClick={() => {
				setWidth(SIDEBAR_MAX);
				save(SIDEBAR_MAX);
			}}
			onKeyDown={(e) => {
				if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
				e.preventDefault();
				const next = clampSidebarWidth(width + (e.key === "ArrowRight" ? 16 : -16));
				setWidth(next);
				save(next);
			}}
			className="lanna-no-drag absolute inset-y-0 right-0 z-10 hidden w-1.5 cursor-col-resize touch-none transition-colors hover:bg-teal/30 focus-visible:bg-teal/40 active:bg-teal/50 max-md:hidden md:block"
		/>
	);
}
