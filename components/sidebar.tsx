"use client";

import {
	createContext,
	useCallback,
	useContext,
	useEffect,
	useMemo,
	useState,
	type CSSProperties,
	type ReactNode,
} from "react";
import { usePathname } from "next/navigation";
import { PanelLeftOpenIcon } from "lucide-react";
import type { ProfileInfo } from "@/components/language-actions";
import { Button } from "@/components/ui/button";
import { Hint } from "@/components/ui/hint";
import { useMedia } from "@/components/ui/use-media";
import type { NavGroupOpenState } from "@/lib/nav";
import { rememberInCookie } from "@/lib/remember";
import { SIDEBAR_FOLDED_COOKIE, SIDEBAR_MAX, clampChatsHeight, clampSidebarWidth } from "@/lib/sidebar-size";
import { cn } from "@/lib/utils";
import { kbdEventForAction } from "@/src/core";

const SIDEBAR_AUTOCLOSE = 900;
const PHONE = "(width < 48rem), (pointer: coarse) and (width < 64rem)";
const NARROW_WINDOW = `(width < ${SIDEBAR_AUTOCLOSE}px)`;
const EXERCISE_ROUTES = ["/lesson", "/exam", "/listen", "/speak", "/phonology", "/speed", "/read", "/watch"];

interface SidebarState {
	open: boolean;
	phone: boolean;
	drawer: boolean;
	toggle: () => void;
	closeDrawer: () => void;
	width: number;
	setWidth: (pixels: number) => void;
	chatsHeight: number;
	setChatsHeight: (pixels: number) => void;
	defaultNavGroups: NavGroupOpenState;
	initialProfile: ProfileInfo | null;
}

const nothing = () => {};
const SidebarContext = createContext<SidebarState>({
	open: false,
	phone: false,
	drawer: false,
	toggle: nothing,
	closeDrawer: nothing,
	width: SIDEBAR_MAX,
	setWidth: nothing,
	chatsHeight: 0,
	setChatsHeight: nothing,
	defaultNavGroups: {},
	initialProfile: null,
});

export const useSidebar = () => useContext(SidebarContext);

interface SidebarProviderProps {
	children: ReactNode;
	defaultCollapsed?: boolean;
	defaultWidth?: number;
	defaultChatsHeight?: number;
	defaultNavGroups?: NavGroupOpenState;
	initialProfile?: ProfileInfo | null;
}

const NO_GROUPS: NavGroupOpenState = {};

export function SidebarProvider({
	children,
	defaultCollapsed = false,
	defaultWidth = SIDEBAR_MAX,
	defaultChatsHeight = 0,
	defaultNavGroups = NO_GROUPS,
	initialProfile = null,
}: SidebarProviderProps) {
	const pathname = usePathname();
	const [width, setWidth] = useState(clampSidebarWidth(defaultWidth));
	const [chatsHeight, setChatsHeight] = useState(clampChatsHeight(defaultChatsHeight));
	const [folded, setFolded] = useState(defaultCollapsed);
	const [openedHere, setOpenedHere] = useState(false);
	const [drawerOpen, setDrawerOpen] = useState(false);
	const [shownPath, setShownPath] = useState(pathname);
	if (shownPath !== pathname) {
		setShownPath(pathname);
		setOpenedHere(false);
		setDrawerOpen(false);
	}
	const inDesktopApp = useDesktopWindow();
	const narrowWindow = useMedia(NARROW_WINDOW) && inDesktopApp;
	const phone = useMedia(PHONE) && !inDesktopApp;

	const exercising = EXERCISE_ROUTES.some((route) => pathname === route || pathname?.startsWith(`${route}/`));
	const open = !narrowWindow && (exercising ? openedHere : !folded);
	const drawer = phone && drawerOpen;

	const closeDrawer = useCallback(() => setDrawerOpen(false), []);
	const toggle = useCallback(() => {
		if (phone) setDrawerOpen(!drawer);
		else if (narrowWindow) window.lanna?.expandWindow();
		else if (exercising) setOpenedHere(!open);
		else {
			setFolded(open);
			rememberInCookie(SIDEBAR_FOLDED_COOKIE, open ? "collapsed" : "open");
		}
	}, [phone, drawer, narrowWindow, exercising, open]);

	useEffect(() => {
		const pressed = kbdEventForAction("toggle-sidebar");
		window.addEventListener(pressed, toggle);
		return () => window.removeEventListener(pressed, toggle);
	}, [toggle]);

	const state = useMemo<SidebarState>(
		() => ({
			open,
			phone,
			drawer,
			toggle,
			closeDrawer,
			width,
			setWidth: (pixels) => setWidth(clampSidebarWidth(pixels)),
			chatsHeight,
			setChatsHeight: (pixels) => setChatsHeight(clampChatsHeight(pixels)),
			defaultNavGroups,
			initialProfile,
		}),
		[open, phone, drawer, toggle, closeDrawer, width, chatsHeight, defaultNavGroups, initialProfile],
	);

	return (
		<SidebarContext value={state}>
			<div
				style={{ "--sidebar-cols": open ? `${width}px` : "3.25rem" } as CSSProperties}
				className={cn(
					"flex h-dvh pt-[env(safe-area-inset-top)] pr-[env(safe-area-inset-right)] pl-[env(safe-area-inset-left)]",
					usePaintedOnce() && "[&_.sidebar-motion]:transition-[width]",
				)}
			>
				{children}
			</div>
		</SidebarContext>
	);
}

function useDesktopWindow(): boolean {
	const [inDesktopApp, setInDesktopApp] = useState(false);
	useEffect(() => {
		const desktop = window.lanna;
		if (!desktop) return;
		setInDesktopApp(true);
		const root = document.documentElement;
		root.classList.add("lanna-electron");
		root.dataset.lannaPlatform = desktop.platform ?? "";
		// Electron's zoom factor scales the page while the macOS window buttons keep their size.
		const applyZoom = (factor: number) => root.style.setProperty("--lanna-zoom", String(factor));
		void desktop.getZoom?.().then(applyZoom);
		return desktop.onZoom?.(applyZoom);
	}, []);
	return inDesktopApp;
}

function usePaintedOnce(): boolean {
	const [painted, setPainted] = useState(false);
	useEffect(() => {
		let frame = requestAnimationFrame(() => {
			frame = requestAnimationFrame(() => setPainted(true));
		});
		return () => cancelAnimationFrame(frame);
	}, []);
	return painted;
}

export function SidebarToggle() {
	const { toggle, drawer } = useSidebar();
	return (
		<Hint label="Open sidebar" action="toggle-sidebar">
			<Button
				variant="ghost"
				size="icon"
				aria-label="Open sidebar"
				aria-expanded={drawer}
				onClick={toggle}
				className="lanna-no-drag hidden shrink-0 phone:inline-flex"
			>
				<PanelLeftOpenIcon className="size-4" />
			</Button>
		</Hint>
	);
}
