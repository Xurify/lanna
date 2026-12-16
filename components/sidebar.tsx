"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { usePathname, useRouter } from "next/navigation";
import {
	ArchiveIcon,
	ArchiveRestoreIcon,
	AudioLinesIcon,
	BellIcon,
	ChevronLeftIcon,
	FileDownIcon,
	PencilIcon,
	PlusIcon,
	ListChecksIcon,
	PanelLeftCloseIcon,
	PanelLeftOpenIcon,
	SearchIcon,
	SettingsIcon,
	Trash2Icon,
	XIcon,
} from "lucide-react";
import { toBlobs, useActivity } from "@/components/activity-dock";
import { LannaAppIcon } from "@/components/lanna-mark";
import { LanguageSwitcher } from "@/components/language-switcher";
import type { ProfileInfo } from "@/components/language-actions";
import { KeyboardShortcuts } from "@/components/keyboard-shortcuts";
import { JumpProvider } from "@/components/quiet/jump";
import type { NavGroupOpenState } from "@/lib/nav";
import { SIDEBAR_MAX, clampChatsHeight, clampSidebarWidth } from "@/lib/sidebar-size";
import {
	preloadSettingsDialog,
	SettingsDialogProvider,
	useSettingsDialog,
} from "@/components/settings/settings-context";
import { Hint } from "@/components/ui/hint";
import { Button } from "@/components/ui/button";
import { CapLabel } from "@/components/ui/cap-label";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { belongsToLayoutAccent, fuzzyScore, timeAgo } from "@/src/core";
import { useServerEvent, useServerResync } from "@/components/server-events";
import type { ChatListItem } from "@/src/core";
import { kbdEventForAction } from "@/src/core";
import { notifySettingsSaved } from "@/components/settings-signal";
import { useNotificationLog } from "@/components/notifications/notification-store";
import { stopPageSpeech } from "@/components/speech-control";
import { PhraseLoopProvider } from "@/components/words/phrase-loop-context";
import { VoiceSessionProvider } from "@/components/chat/voice-session";
import { setVoiceMode, useVoiceModeSetting } from "@/components/chat/voice-setting";
import { SelectionWordBankTrigger } from "@/components/words/selection-word-bank-trigger";
export { timeAgo };

import type { UpdateState } from "@/components/settings/update-settings.tsx";
import { SessionRow, RenameRow, AlarmSidebarRow } from "./sidebar-rows";
import { chatsMinHeight, ChatsResizer, SidebarResizer } from "./sidebar-resizers";

const MenuShell = dynamic(() => import("@/components/menu-shell").then((module) => module.MenuShell), {
	ssr: false,
});
const DeleteSessionDialog = dynamic(
	() => import("@/components/delete-session-dialog").then((module) => module.DeleteSessionDialog),
	{ ssr: false },
);
const DeleteSessionsDialog = dynamic(
	() => import("@/components/delete-sessions-dialog").then((module) => module.DeleteSessionsDialog),
	{ ssr: false },
);
const NotificationsDialog = dynamic(
	() => import("@/components/notifications/notifications-dialog").then((module) => module.NotificationsDialog),
	{ ssr: false },
);
const ActivitySection = dynamic(
	() => import("@/components/activity-section").then((module) => module.ActivitySection),
	{ ssr: false },
);
const SIDEBAR_AUTOCLOSE = 900;

const PHONE_QUERY = "(width < 48rem), (pointer: coarse) and (width < 64rem)";

// YouTube embeds refuse to play when the user agent names Electron.
const IS_ELECTRON =
	typeof window !== "undefined" && (!!window.lanna?.platform || navigator.userAgent.includes("Electron"));

declare global {
	interface Window {
		lanna?: {
			platform?: string;
			expandWindow: () => void;
			setTheme?: (night: boolean) => void;
			onZoom?: (cb: (factor: number) => void) => () => void;
			getZoom?: () => Promise<number>;
			onUpdateStatus?: (cb: (status: UpdateState) => void) => () => void;
			getUpdateState?: () => Promise<UpdateState>;
			checkForUpdates?: () => Promise<void>;
			installUpdate?: () => void;
			onOpenSettings?: (cb: (section: string) => void) => () => void;
			storage?: {
				cacheSize: () => Promise<number>;
				clearCache: () => Promise<number>;
			};
			fonts?: { list: () => Promise<string[]> };
			notifications?: {
				notify: (payload: { id: string; title: string; body: string }) => Promise<boolean>;
				onOpen?: (cb: (id: string) => void) => () => void;
			};
			alarm?: {
				ring: (payload: { title: string; body: string }) => Promise<boolean>;
				stop: () => Promise<boolean>;
				keepAwake: (mode: "off" | "app" | "display") => Promise<boolean>;
			};
			youtube?: {
				status: () => Promise<{ available: boolean; connected: boolean }>;
				connect: () => Promise<{ available: boolean; connected: boolean }>;
				read: (list: "history" | "recommended" | "subscriptions") => Promise<{ signedIn: boolean; html?: string }>;
				account?: () => Promise<{ signedIn: boolean; text?: string }>;
				disconnect: () => Promise<{ available: boolean; connected: boolean }>;
			};
		};
	}
}

const SidebarContext = createContext<{
	open: boolean;
	drawer: boolean;
	phone: boolean;
	toggle: () => void;
	closeDrawer: () => void;
	collapsed: boolean;
	toggleCollapsed: () => void;
	width: number;
	setWidth: (px: number) => void;
	chatsHeight: number;
	setChatsHeight: (px: number) => void;
	defaultNavGroups: NavGroupOpenState;
	initialProfile: ProfileInfo | null;
}>({
	open: false,
	drawer: false,
	phone: false,
	toggle: () => {},
	closeDrawer: () => {},
	collapsed: false,
	toggleCollapsed: () => {},
	width: 288,
	setWidth: () => {},
	chatsHeight: 0,
	setChatsHeight: () => {},
	defaultNavGroups: {},
	initialProfile: null,
});

export function useSidebar() {
	return useContext(SidebarContext);
}

const TASK_ROUTES = ["/lesson", "/exam", "/listen", "/speak", "/phonology", "/speed", "/read", "/watch"];

function isTaskRoute(pathname: string | null): boolean {
	if (!pathname) return false;
	return TASK_ROUTES.some((r) => pathname === r || pathname.startsWith(`${r}/`));
}

export function SidebarProvider({
	children,
	defaultCollapsed = false,
	defaultWidth = SIDEBAR_MAX,
	defaultChatsHeight = 0,
	defaultNavGroups = {},
	initialProfile = null,
}: {
	children: React.ReactNode;
	defaultCollapsed?: boolean;
	defaultWidth?: number;
	defaultChatsHeight?: number;
	defaultNavGroups?: NavGroupOpenState;
	initialProfile?: ProfileInfo | null;
}) {
	const [width, setWidthState] = useState(clampSidebarWidth(defaultWidth));
	const setWidth = useCallback((px: number) => setWidthState(clampSidebarWidth(px)), []);
	const [chatsHeight, setChatsHeightState] = useState(clampChatsHeight(defaultChatsHeight));
	const setChatsHeight = useCallback((px: number) => setChatsHeightState(clampChatsHeight(px)), []);
	const [collapsed, setCollapsed] = useState(defaultCollapsed);
	const pathname = usePathname();
	const forcedFolded = isTaskRoute(pathname);
	const [revealedOn, setRevealedOn] = useState<string | null>(null);
	const [seenPath, setSeenPath] = useState(pathname);
	if (seenPath !== pathname) {
		setSeenPath(pathname);
		if (revealedOn !== null) setRevealedOn(null);
	}
	const revealed = revealedOn === pathname;
	const toggleCollapsed = useCallback(() => {
		if (forcedFolded) {
			setRevealedOn((r) => (r === pathname ? null : pathname));
			return;
		}
		setCollapsed((c) => {
			document.cookie = `lanna-sidebar=${c ? "open" : "collapsed"}; path=/; max-age=31536000; samesite=lax`;
			return !c;
		});
	}, [forcedFolded, pathname]);
	useServerEvent("subscriptions-changed", () => notifySettingsSaved("keys"));
	const [narrow, setNarrow] = useState(false);
	const [mounted, setMounted] = useState(false);
	const folded = narrow || (forcedFolded ? !revealed : collapsed);
	const open = !folded;

	useEffect(() => {
		// React requires server HTML and the first client render to match, or it reports a hydration mismatch.
		if (IS_ELECTRON) {
			document.documentElement.classList.add("lanna-electron");
			document.documentElement.dataset.lannaPlatform = window.lanna?.platform ?? "";
		}

		// Electron zoomFactor scales the page; macOS traffic lights keep their physical size.
		const setZoomVar = (factor: number) => document.documentElement.style.setProperty("--lanna-zoom", String(factor));
		const off = window.lanna?.onZoom?.(setZoomVar);
		void window.lanna?.getZoom?.().then(setZoomVar);

		// Test DOMs have no requestAnimationFrame.
		const frame =
			typeof requestAnimationFrame === "function"
				? requestAnimationFrame
				: (cb: () => void) => setTimeout(cb, 16) as unknown as number;
		const cancel = typeof cancelAnimationFrame === "function" ? cancelAnimationFrame : (id: number) => clearTimeout(id);
		let inner = 0;
		const outer = frame(() => {
			inner = frame(() => setMounted(true));
		});
		return () => {
			off?.();
			cancel(outer);
			cancel(inner);
		};
	}, []);

	useEffect(() => {
		if (!IS_ELECTRON) return;
		const onResize = () => setNarrow(window.innerWidth < SIDEBAR_AUTOCLOSE);
		onResize();
		window.addEventListener("resize", onResize);
		return () => window.removeEventListener("resize", onResize);
	}, []);

	const [phone, setPhone] = useState(false);
	const [drawer, setDrawer] = useState(false);
	useEffect(() => {
		if (IS_ELECTRON || typeof window.matchMedia !== "function") return;
		const mq = window.matchMedia(PHONE_QUERY);
		const sync = () => {
			setPhone(mq.matches);
			if (!mq.matches) setDrawer(false);
		};
		sync();
		mq.addEventListener("change", sync);
		return () => mq.removeEventListener("change", sync);
	}, []);
	const closeDrawer = useCallback(() => setDrawer(false), []);

	const toggle = useCallback(() => {
		if (phone) {
			setDrawer((v) => !v);
			return;
		}
		if (narrow) {
			window.lanna?.expandWindow();
			return;
		}
		toggleCollapsed();
	}, [narrow, phone, toggleCollapsed]);

	useEffect(() => {
		const event = kbdEventForAction("toggle-sidebar");
		const onToggle = () => toggle();
		window.addEventListener(event, onToggle);
		return () => window.removeEventListener(event, onToggle);
	}, [toggle]);

	return (
		<SidebarContext.Provider
			value={{
				open,
				drawer,
				phone,
				toggle,
				closeDrawer,
				collapsed: folded,
				toggleCollapsed,
				width,
				setWidth,
				chatsHeight,
				setChatsHeight,
				defaultNavGroups,
				initialProfile,
			}}
		>
			<div
				style={{ "--sidebar-cols": folded ? "3.25rem" : `${width}px` } as React.CSSProperties}
				className={cn(
					"flex h-dvh pt-[env(safe-area-inset-top)] pr-[env(safe-area-inset-right)] pl-[env(safe-area-inset-left)]",
					mounted && "[&_.sidebar-motion]:transition-[width,margin,opacity]",
				)}
			>
				{children}
			</div>
		</SidebarContext.Provider>
	);
}

export function SidebarToggle() {
	const { open, drawer, phone, toggle } = useSidebar();
	const shown = phone ? !drawer : !open;
	return (
		<span
			className={cn(
				"sidebar-motion lanna-no-drag relative flex h-9 shrink-0 items-center justify-center overflow-hidden pointer-coarse:overflow-visible duration-200",
				"w-0 -mr-3",
				drawer
					? "max-md:w-0 max-md:-mr-3 touch-narrow:w-0 touch-narrow:-mr-3"
					: "max-md:w-9 max-md:mr-0 touch-narrow:w-9 touch-narrow:mr-0",
			)}
		>
			<Hint label="Open sidebar" action="toggle-sidebar">
				<Button
					variant="ghost"
					size="icon"
					aria-label="Open sidebar"
					aria-hidden={!shown}
					tabIndex={shown ? 0 : -1}
					onClick={toggle}
					className={cn(
						"sidebar-motion duration-200 pointer-coarse:size-11",
						open ? "pointer-events-none opacity-0" : "opacity-100",
						drawer
							? "max-md:pointer-events-none max-md:opacity-0 touch-narrow:pointer-events-none touch-narrow:opacity-0"
							: "max-md:pointer-events-auto max-md:opacity-100 touch-narrow:pointer-events-auto touch-narrow:opacity-100",
					)}
				>
					<PanelLeftOpenIcon className="size-4" />
				</Button>
			</Hint>
		</span>
	);
}

type SessionKindFilter = "all" | "practice" | "chat";

const CTX_ITEM =
	"flex items-center gap-2.5 rounded-sm px-2.5 py-1.5 text-left text-foreground transition-colors hover:bg-accent";
const CTX_ICON = "size-3.5 shrink-0 text-muted-foreground";

function SessionsSidebar() {
	const {
		open,
		drawer,
		phone,
		toggle,
		closeDrawer,
		collapsed,
		toggleCollapsed,
		width,
		setWidth,
		chatsHeight,
		setChatsHeight,
		initialProfile,
	} = useSidebar();
	const visible = phone ? drawer : open;
	const [chats, setChats] = useState<ChatListItem[] | null>(null);
	const [query, setQuery] = useState("");
	const [searching, setSearching] = useState(false);
	const [kindFilter, setKindFilter] = useState<SessionKindFilter>("all");
	const [viewArchived, setViewArchived] = useState(false);
	const archivedCount = useMemo(() => (chats ?? []).filter((c) => c.archived).length, [chats]);
	const inArchive = viewArchived && archivedCount > 0;
	const chatsSectionRef = useRef<HTMLElement>(null);
	const navScrollRef = useRef<HTMLDivElement>(null);
	const searchBoxRef = useRef<HTMLDivElement>(null);
	const { feed } = useActivity();
	const agentsRunning = useMemo(() => toBlobs(feed).length > 0 || feed.tasks.length > 0, [feed]);
	const pathname = usePathname();
	const router = useRouter();
	const { open: openSettings } = useSettingsDialog();
	const [notificationsOpen, setNotificationsOpen] = useState(false);
	const { unread: unreadNotifications } = useNotificationLog();
	const voiceOn = useVoiceModeSetting();

	const newSession = useCallback(() => {
		router.push("/chat/new");
	}, [router]);

	const shown = useMemo(() => {
		const q = query.trim();
		let list = chats?.filter((c) => c.archived === inArchive) ?? null;
		if (list && kindFilter !== "all") {
			list = list.filter((c) => c.kind === kindFilter);
		}
		if (!list) return list;
		if (!q) return list;
		return list
			.map((c) => ({ c, score: fuzzyScore(q, c.title) }))
			.filter((r): r is { c: (typeof list)[number]; score: number } => r.score !== null)
			.sort((a, b) => b.score - a.score)
			.map((r) => r.c);
	}, [chats, query, kindFilter, inArchive]);

	const refreshInFlightRef = useRef(false);
	const refresh = useCallback(async () => {
		if (refreshInFlightRef.current) return;
		refreshInFlightRef.current = true;
		try {
			const res = await fetch("/api/chats", { cache: "no-store" });
			const d = (await res.json()) as { chats: ChatListItem[] };
			setChats(d.chats);
		} catch {
			setChats((prev) => prev ?? []);
		} finally {
			refreshInFlightRef.current = false;
		}
	}, []);

	useEffect(() => {
		const onRenamed = (e: Event) => {
			const { id, title } = (e as CustomEvent<{ id: string; title: string }>).detail;
			setChats((prev) => (prev ? prev.map((c) => (c.id === id ? { ...c, title } : c)) : prev));
		};
		window.addEventListener("lanna:chat-renamed", onRenamed);
		return () => window.removeEventListener("lanna:chat-renamed", onRenamed);
	}, []);

	const chatsRef = useRef(chats);
	chatsRef.current = chats;
	useEffect(() => {
		const onTurnState = (e: Event) => {
			const { id, running } = (e as CustomEvent<{ id: string; running: boolean }>).detail;
			if (running) {
				if (chatsRef.current?.some((c) => c.id === id)) {
					setChats((prev) => (prev ? prev.map((c) => (c.id === id ? { ...c, busy: true } : c)) : prev));
				} else {
					void refresh();
				}
				return;
			}
			setChats((prev) => (prev ? prev.map((c) => (c.id === id ? { ...c, busy: false } : c)) : prev));
			void refresh();
		};
		window.addEventListener("lanna:turn-state", onTurnState);
		return () => window.removeEventListener("lanna:turn-state", onTurnState);
	}, [refresh]);

	const refreshRef = useRef(refresh);
	refreshRef.current = refresh;
	const eventDebounceRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
	const scheduleEventRefresh = () => {
		if (eventDebounceRef.current) clearTimeout(eventDebounceRef.current);
		eventDebounceRef.current = setTimeout(() => {
			eventDebounceRef.current = undefined;
			void refreshRef.current();
		}, 250);
	};
	useServerEvent("chats-changed", scheduleEventRefresh);
	useServerEvent("turn-started", scheduleEventRefresh);
	useServerEvent("turn-settled", scheduleEventRefresh);
	useServerEvent("compaction-changed", scheduleEventRefresh);
	useServerResync(() => void refreshRef.current());
	useEffect(
		() => () => {
			if (eventDebounceRef.current) clearTimeout(eventDebounceRef.current);
		},
		[],
	);

	const [kbdIndex, setKbdIndex] = useState<number | null>(null);
	const searchRef = useRef<HTMLInputElement>(null);
	const closeSearch = useCallback(() => {
		setSearching(false);
		setQuery("");
		setKindFilter("all");
		setKbdIndex(null);
	}, []);
	const listRef = useRef<HTMLDivElement>(null);

	const [ctxChatId, setCtxChatId] = useState<string | null>(null);
	const ctxAnchorRef = useRef<HTMLElement | null>(null);
	const [renamingId, setRenamingId] = useState<string | null>(null);
	const [deleting, setDeleting] = useState<ChatListItem | null>(null);

	const [selectMode, setSelectMode] = useState(false);
	const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
	const [bulkOpen, setBulkOpen] = useState(false);
	const anchorRef = useRef<number | null>(null);
	const exitSelect = useCallback(() => {
		setSelectMode(false);
		setSelected(new Set());
		setBulkOpen(false);
		anchorRef.current = null;
	}, []);
	const selectedChats = useMemo(() => (chats ?? []).filter((c) => selected.has(c.id)), [chats, selected]);
	const allShownSelected = !!shown && shown.length > 0 && shown.every((c) => selected.has(c.id));

	const onRowClick = (e: React.MouseEvent<HTMLButtonElement>, c: ChatListItem, i: number) => {
		const list = shown ?? [];
		if (e.shiftKey && anchorRef.current !== null) {
			const [a, b] = [Math.min(anchorRef.current, i), Math.max(anchorRef.current, i)];
			setSelectMode(true);
			setSelected((prev) => new Set([...prev, ...list.slice(a, b + 1).map((x) => x.id)]));
			return;
		}
		if (selectMode || e.shiftKey || e.ctrlKey || e.metaKey) {
			setSelectMode(true);
			anchorRef.current = i;
			setSelected((prev) => {
				const next = new Set(prev);
				if (next.has(c.id)) next.delete(c.id);
				else next.add(c.id);
				return next;
			});
			return;
		}
		setKbdIndex(null);
		router.push(`/chat/${c.id}`);
	};

	useEffect(() => {
		if (!selectMode || bulkOpen) return;
		const onKeyDown = (e: KeyboardEvent) => {
			if (e.key !== "Escape" || e.target instanceof HTMLInputElement) return;
			e.stopPropagation();
			exitSelect();
		};
		document.addEventListener("keydown", onKeyDown);
		return () => document.removeEventListener("keydown", onKeyDown);
	}, [selectMode, bulkOpen, exitSelect]);

	const openContextFor = (anchor: HTMLButtonElement, chat: ChatListItem) => {
		ctxAnchorRef.current = anchor;
		setCtxChatId(chat.id);
	};

	const openContext = (event: React.MouseEvent<HTMLButtonElement>, chat: ChatListItem) => {
		event.preventDefault();
		openContextFor(event.currentTarget, chat);
	};
	useEffect(() => {
		if (ctxChatId === null) return;
		const onPointerDown = (e: PointerEvent) => {
			const target = e.target as Node;
			if (target instanceof Element && target.closest("[data-lanna-menu]")) return;
			if (ctxAnchorRef.current?.contains(target)) return;
			setCtxChatId(null);
		};
		const onKeyDown = (e: KeyboardEvent) => {
			if (e.key === "Escape") {
				e.stopPropagation();
				setCtxChatId(null);
			}
		};
		const onScroll = (e: Event) => {
			if (e.target instanceof Element && e.target.closest("[data-lanna-menu]")) return;
			setCtxChatId(null);
		};
		document.addEventListener("pointerdown", onPointerDown);
		document.addEventListener("keydown", onKeyDown);
		// Scroll does not bubble; the capture phase sees every scroll container's scroll.
		document.addEventListener("scroll", onScroll, true);
		return () => {
			document.removeEventListener("pointerdown", onPointerDown);
			document.removeEventListener("keydown", onKeyDown);
			document.removeEventListener("scroll", onScroll, true);
		};
	}, [ctxChatId]);

	const commitRename = useCallback(async (id: string, next: string) => {
		setRenamingId(null);
		const t = next.trim();
		if (t === "") return;
		try {
			const res = await fetch(`/api/chats/${id}`, {
				method: "PUT",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ title: t }),
			});
			if (!res.ok) throw new Error(`rename failed: ${res.status}`);
			window.dispatchEvent(new CustomEvent("lanna:chat-renamed", { detail: { id, title: t } }));
		} catch (err) {
			console.error("rename failed:", err);
		}
	}, []);

	const onDeleted = useCallback(
		(id: string) => {
			setDeleting(null);
			setChats((prev) => (prev ? prev.filter((c) => c.id !== id) : prev));
			window.dispatchEvent(new CustomEvent("lanna:chat-deleted", { detail: { ids: [id] } }));
			if (pathname === `/chat/${id}`) router.push("/");
		},
		[pathname, router],
	);

	const onBulkDeleted = useCallback(
		(ids: string[]) => {
			const gone = new Set(ids);
			setChats((prev) => (prev ? prev.filter((c) => !gone.has(c.id)) : prev));
			setSelected((prev) => new Set([...prev].filter((id) => !gone.has(id))));
			window.dispatchEvent(new CustomEvent("lanna:chat-deleted", { detail: { ids } }));
			if (ids.some((id) => pathname === `/chat/${id}`)) router.push("/");
		},
		[pathname, router],
	);

	const setArchived = useCallback(
		async (ids: string[], archived: boolean) => {
			const targets = new Set(ids);
			setChats((prev) => (prev ? prev.map((c) => (targets.has(c.id) ? { ...c, archived } : c)) : prev));
			const results = await Promise.allSettled(
				ids.map(async (id) => {
					const res = await fetch(`/api/chats/${id}`, {
						method: "PUT",
						headers: { "Content-Type": "application/json" },
						body: JSON.stringify({ archived }),
					});
					if (!res.ok) throw new Error(`archive failed: ${res.status}`);
				}),
			);
			if (results.some((r) => r.status === "rejected")) void refresh();
		},
		[refresh],
	);

	useEffect(() => {
		const onFocusSearch = () => {
			if (!visible) toggle();
			// React applies autoFocus only when the element mounts.
			setSearching(true);
			requestAnimationFrame(() => searchRef.current?.focus());
		};
		window.addEventListener("lanna:kbd-sessions-search", onFocusSearch);
		return () => window.removeEventListener("lanna:kbd-sessions-search", onFocusSearch);
	}, [visible, toggle]);

	useEffect(() => {
		closeDrawer();
	}, [pathname, closeDrawer]);
	useEffect(() => {
		if (!drawer) return;
		const onKeyDown = (e: KeyboardEvent) => {
			if (e.key === "Escape") closeDrawer();
		};
		window.addEventListener("keydown", onKeyDown);
		return () => window.removeEventListener("keydown", onKeyDown);
	}, [drawer, closeDrawer]);

	useEffect(() => {
		if (kbdIndex === null) return;
		listRef.current?.querySelectorAll("button")[kbdIndex]?.scrollIntoView({ block: "nearest" });
	}, [kbdIndex]);

	useEffect(() => {
		if (!visible) return;
		void refresh();
	}, [visible, refresh]);

	return (
		<>
			{drawer && <div className="lanna-fade fixed inset-0 z-40 bg-black/50" onClick={closeDrawer} aria-hidden="true" />}
			<aside
				data-sidebar=""
				style={{ "--sw": `${width}px` } as React.CSSProperties}
				className={cn(
					"sidebar-motion shrink-0 overflow-hidden duration-200 md:relative",
					open ? "w-72 md:w-[var(--sw)]" : "w-0 md:w-13",
					collapsed && "lanna-collapsed-col",
					"max-md:fixed max-md:inset-y-0 max-md:left-0 max-md:z-50 touch-narrow:fixed touch-narrow:inset-y-0 touch-narrow:left-0 touch-narrow:z-50",
					drawer
						? "max-md:w-72 max-md:shadow-2xl touch-narrow:w-72 touch-narrow:shadow-2xl"
						: "max-md:w-0 touch-narrow:w-0",
				)}
			>
				{collapsed && (
					<div
						className="lanna-drag hidden h-full w-full flex-col items-center border-r bg-side lanna-side pt-3 md:flex"
						data-testid="sidebar-folded"
					>
						<Hint label="Open sidebar" action="toggle-sidebar" side="right">
							<Button
								variant="ghost"
								size="icon"
								aria-label="Open sidebar"
								onClick={toggle}
								data-testid="sidebar-open"
								className="lanna-no-drag text-ink-3 hover:text-foreground"
							>
								<PanelLeftOpenIcon className="size-4" />
							</Button>
						</Hint>
					</div>
				)}
				<div
					inert={!visible}
					className={cn(
						"@container flex h-full w-72 flex-col border-r bg-side lanna-side md:w-[var(--sw)] max-md:pt-[env(safe-area-inset-top)] max-md:pb-[env(safe-area-inset-bottom)] touch-narrow:pt-[env(safe-area-inset-top)] touch-narrow:pb-[env(safe-area-inset-bottom)]",
						collapsed && "md:hidden",
					)}
				>
					<div className="lanna-drag lanna-lights-gutter flex items-center justify-between px-4 py-3">
						<Hint label="Home" side="right">
							<Link
								href="/"
								aria-label="Home"
								className="lanna-no-drag flex size-9 shrink-0 items-center justify-center rounded-md transition-colors hover:bg-accent hover:text-accent-foreground"
							>
								<LannaAppIcon className="size-7 rounded-[7px]" />
							</Link>
						</Hint>
						<Link
							href="/"
							tabIndex={-1}
							className="lanna-no-drag mr-auto ml-1.5 flex items-center text-[15px] font-extrabold tracking-tight"
						>
							Lanna
						</Link>
						<Hint label="Collapse sidebar" action="toggle-sidebar">
							<Button
								variant="ghost"
								size="icon"
								aria-label="Collapse sidebar"
								onClick={toggleCollapsed}
								data-testid="sidebar-collapse"
								className="lanna-no-drag max-md:hidden touch-narrow:hidden"
							>
								<PanelLeftCloseIcon className="size-4" />
							</Button>
						</Hint>
						<Hint label="Close menu" action="toggle-sidebar">
							<Button
								variant="ghost"
								size="icon"
								aria-label="Close menu"
								onClick={toggle}
								className="lanna-no-drag md:hidden touch-narrow:inline-flex"
							>
								<PanelLeftCloseIcon className="size-4" />
							</Button>
						</Hint>
					</div>

					<div
						ref={navScrollRef}
						className="min-h-0 overflow-y-auto pt-1 [scrollbar-gutter:stable]"
						data-testid="sidebar-nav-scroll"
					>
						<LanguageSwitcher phone={phone} drawerOpen={drawer} initialProfile={initialProfile} />
					</div>

					<section
						ref={chatsSectionRef}
						aria-label="Chats"
						style={chatsHeight ? { minHeight: chatsMinHeight(chatsHeight) } : undefined}
						className="relative mx-3 mt-2 flex min-h-[13rem] shrink-0 flex-1 flex-col border-t border-border/50 pt-3"
					>
						<ChatsResizer
							sectionRef={chatsSectionRef}
							navRef={navScrollRef}
							height={chatsHeight}
							setHeight={setChatsHeight}
						/>
						<div ref={searchBoxRef} className="flex flex-col gap-1.5">
							<div className="flex h-8 items-center">
								{searching ? (
									<span className="relative flex-1">
										<Input
											ref={searchRef}
											autoFocus
											data-testid="session-search"
											value={query}
											onChange={(e) => {
												setQuery(e.target.value);
												setKbdIndex(null);
											}}
											onBlur={(e) => {
												if (e.relatedTarget instanceof Node && searchBoxRef.current?.contains(e.relatedTarget)) return;
												if (!query.trim() && kindFilter === "all") closeSearch();
											}}
											onKeyDown={(event) => {
												if (belongsToLayoutAccent(event.nativeEvent)) return;
												if (event.key === "Escape") {
													event.stopPropagation();
													closeSearch();
													return;
												}
												if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
												const count = shown?.length ?? 0;
												if (count === 0) return;
												if (event.key === "ArrowDown" || event.key === "ArrowUp") {
													event.preventDefault();
													const direction = event.key === "ArrowDown" ? 1 : -1;
													setKbdIndex((index) =>
														index === null || index >= count
															? direction === 1
																? 0
																: count - 1
															: (index + direction + count) % count,
													);
													return;
												}
												if (event.key === "Enter") {
													const target = shown![kbdIndex !== null && kbdIndex < count ? kbdIndex : 0];
													if (!target) return;
													event.preventDefault();
													router.push(`/chat/${target.id}`);
													setKbdIndex(null);
													event.currentTarget.blur();
												}
											}}
											placeholder="Search chats"
											aria-label="Search chats"
											className="h-8 rounded-lg border-0 bg-card pl-8 pr-8 text-sm pointer-coarse:text-[16px] shadow-none placeholder:text-muted-foreground"
										/>
										<SearchIcon className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
										<button
											type="button"
											aria-label="Close search"
											data-testid="session-search-close"
											onClick={closeSearch}
											className="absolute right-1 top-1/2 grid size-6 -translate-y-1/2 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
										>
											<XIcon className="size-3.5" />
										</button>
									</span>
								) : (
									<>
										{inArchive ? (
											<button
												type="button"
												data-testid="session-archive-back"
												onClick={() => {
													setViewArchived(false);
													setKbdIndex(null);
												}}
												className="-ml-1 flex h-8 items-center gap-1 rounded-lg pr-2 pl-1 text-xs font-bold text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
											>
												<ChevronLeftIcon className="size-3.5" />
												Archived
											</button>
										) : (
											<h2 className="px-2.5 text-xs font-bold text-muted-foreground">Chats</h2>
										)}
										<Hint label={selectMode ? "Done selecting" : "Select chats to archive or delete"} side="bottom">
											<Button
												type="button"
												variant="ghost"
												size="sm"
												aria-label={selectMode ? "Done selecting" : "Select chats"}
												aria-pressed={selectMode}
												data-testid="session-select-toggle"
												onClick={() => (selectMode ? exitSelect() : setSelectMode(true))}
												className={cn(
													"ml-auto rounded-lg text-muted-foreground",
													selectMode && "bg-accent text-foreground",
												)}
											>
												<ListChecksIcon className="size-3.5" />
												<span className="cap-center hidden text-[12px] font-[550] @[15rem]:inline">
													{selectMode ? "Done" : "Select"}
												</span>
											</Button>
										</Hint>
										<Hint label="Search chats" action="sessions-search" side="bottom">
											<Button
												type="button"
												variant="ghost"
												size="icon-sm"
												aria-label="Search chats"
												data-testid="session-search-open"
												onClick={() => setSearching(true)}
												className="rounded-lg text-muted-foreground"
											>
												<SearchIcon className="size-3.5" />
											</Button>
										</Hint>
									</>
								)}
								<Hint label="New chat" action="new-session" side="right">
									<Button
										type="button"
										variant="ghost"
										size="icon-sm"
										data-testid="new-session"
										onClick={() => void newSession()}
										aria-label="New chat with your tutor"
										className="ml-1 shrink-0 rounded-lg text-muted-foreground"
									>
										<PlusIcon className="size-4" />
									</Button>
								</Hint>
							</div>
							{searching && (
								<div
									className="flex items-center gap-1"
									role="group"
									aria-label="Show"
									data-testid="session-kind-filter"
								>
									{(["all", "chat", "practice"] as const).map((f) => (
										<button
											key={f}
											type="button"
											data-testid={`kind-filter-${f}`}
											aria-pressed={kindFilter === f}
											onClick={() => {
												setKindFilter(f);
												setKbdIndex(null);
											}}
											className={cn(
												"rounded-full px-2.5 py-0.5 text-xs font-semibold transition-colors",
												kindFilter === f ? "bg-accent text-foreground" : "text-muted-foreground hover:text-foreground",
											)}
										>
											{f === "all" ? "All" : f === "chat" ? "Chat" : "Practice"}
										</button>
									))}
								</div>
							)}
							{selectMode && (
								<div className="flex h-8 items-center gap-1 pl-2.5 whitespace-nowrap" data-testid="session-select-bar">
									<span className="mr-1 text-xs font-bold tabular-nums text-foreground" aria-live="polite">
										{selectedChats.length} selected
									</span>
									<Button
										type="button"
										variant="ghost"
										size="xs"
										data-testid="session-select-all"
										onClick={() => setSelected(allShownSelected ? new Set() : new Set((shown ?? []).map((c) => c.id)))}
										className="text-muted-foreground"
									>
										{allShownSelected ? "Clear" : "Select all"}
									</Button>
									<Button
										type="button"
										variant="ghost"
										size="xs"
										data-testid="session-select-done"
										onClick={exitSelect}
										className="ml-auto text-muted-foreground"
									>
										Done
									</Button>
								</div>
							)}
						</div>

						<div ref={listRef} className="-mx-1 mt-1 min-h-0 flex-1 overflow-y-auto px-1 pb-2">
							{shown === null ? (
								<div aria-busy="true" aria-label="Loading chats" className="flex flex-col">
									{[0, 1, 2].map((i) => (
										<div key={i} className="flex flex-col gap-1.5 px-2.5 py-2">
											<div className="h-3.5 w-3/4 animate-pulse rounded bg-accent" />
											<div className="h-2.5 w-1/4 animate-pulse rounded bg-accent/60" />
										</div>
									))}
								</div>
							) : shown.length === 0 ? (
								<p className="px-2.5 py-2 text-xs text-muted-foreground">
									{query.trim()
										? `No chats match “${query.trim()}”.`
										: kindFilter !== "all"
											? kindFilter === "chat"
												? "No chats yet."
												: "No practice chats yet."
											: "Your chats with the tutor show up here."}
								</p>
							) : (
								shown.map((c, i) =>
									renamingId === c.id ? (
										<RenameRow
											key={c.id}
											chat={c}
											onCommit={(next) => void commitRename(c.id, next)}
											onCancel={() => setRenamingId(null)}
										/>
									) : (
										<SessionRow
											key={c.id}
											chat={c}
											active={pathname === `/chat/${c.id}`}
											kbdSelected={i === kbdIndex}
											selectMode={selectMode}
											selected={selected.has(c.id)}
											onOpen={(e) => onRowClick(e, c, i)}
											onContextMenu={(event) => openContext(event, c)}
											onLongPress={(anchor) => openContextFor(anchor, c)}
										/>
									),
								)
							)}
							{!inArchive && archivedCount > 0 && !query.trim() && (
								<button
									type="button"
									data-testid="session-archive-open"
									onClick={() => {
										setViewArchived(true);
										setKbdIndex(null);
									}}
									className="mt-1 flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-semibold text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
								>
									<ArchiveIcon className="size-3.5" />
									Archived
									<span className="ml-auto tabular-nums">{archivedCount}</span>
								</button>
							)}
						</div>
						{selectMode && (
							<div className="flex gap-1.5 pt-3 pb-4">
								<Button
									type="button"
									variant="secondary"
									data-testid="session-select-archive"
									onClick={() => {
										void setArchived(
											selectedChats.map((c) => c.id),
											!inArchive,
										);
										exitSelect();
									}}
									disabled={selectedChats.length === 0}
									className="min-w-0 flex-1 rounded-lg font-semibold"
								>
									{inArchive ? <ArchiveRestoreIcon /> : <ArchiveIcon />}
									{inArchive ? "Unarchive" : "Archive"}
								</Button>
								<Button
									type="button"
									variant="destructive-soft"
									data-testid="session-select-delete"
									onClick={() => setBulkOpen(true)}
									disabled={selectedChats.length === 0}
									className="min-w-0 flex-1 rounded-lg font-semibold"
								>
									<Trash2Icon />
									Delete
								</Button>
							</div>
						)}
					</section>

					{agentsRunning && <ActivitySection />}

					<div className="border-t border-border/50 px-3 py-2">
						<button
							type="button"
							onClick={() => setVoiceMode(!voiceOn)}
							aria-pressed={voiceOn}
							data-testid="sidebar-voice-toggle"
							className={cn(
								"flex h-9 w-full items-center gap-2.5 rounded-lg px-2.5 text-sm font-semibold transition-colors hover:bg-accent hover:text-foreground",
								voiceOn ? "text-teal-2" : "text-muted-foreground",
							)}
						>
							<AudioLinesIcon className="size-[18px]" aria-hidden="true" />
							<CapLabel>Tutor voice</CapLabel>
							{voiceOn && <CapLabel className="ml-auto text-xs text-teal">On</CapLabel>}
						</button>
						<AlarmSidebarRow active={pathname === "/alarm"} onNavigate={closeDrawer} />
						<button
							type="button"
							onClick={() => setNotificationsOpen(true)}
							data-testid="notifications-entry"
							className="flex h-9 w-full items-center gap-2.5 rounded-lg px-2.5 text-sm font-semibold text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
						>
							<BellIcon className="size-[18px]" />
							<CapLabel>Notifications</CapLabel>
							{unreadNotifications > 0 && (
								<CapLabel
									className="ml-auto text-xs tabular-nums text-teal"
									data-testid="notifications-unread"
									aria-label={`${unreadNotifications} new`}
								>
									{unreadNotifications}
								</CapLabel>
							)}
						</button>
						<Hint label="Settings" action="open-settings" side="right">
							<button
								type="button"
								onClick={() => openSettings()}
								onPointerEnter={preloadSettingsDialog}
								onFocus={preloadSettingsDialog}
								data-testid="settings-entry"
								className="flex h-9 w-full items-center gap-2.5 rounded-lg px-2.5 text-sm font-semibold text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
							>
								<SettingsIcon className="size-[18px]" />
								<CapLabel>Settings</CapLabel>
							</button>
						</Hint>
					</div>
				</div>

				{notificationsOpen && (
					<NotificationsDialog
						onClose={() => setNotificationsOpen(false)}
						onOpenSettings={() => openSettings("notifications")}
					/>
				)}

				{ctxChatId !== null && (
					<MenuShell
						anchorRef={ctxAnchorRef}
						testid="session-context-menu"
						preferredSide="down"
						menuClass="flex w-52 flex-col gap-0.5 rounded-xl border bg-card p-2 text-xs shadow-xl"
					>
						<button
							type="button"
							data-testid="ctx-rename"
							onClick={() => {
								setRenamingId(ctxChatId);
								setCtxChatId(null);
							}}
							className={CTX_ITEM}
						>
							<PencilIcon className={CTX_ICON} aria-hidden="true" />
							<CapLabel>Rename</CapLabel>
						</button>
						<button
							type="button"
							data-testid="ctx-export-md"
							onClick={() => {
								const chatId = ctxChatId;
								setCtxChatId(null);
								const a = document.createElement("a");
								a.href = `/api/chats/${chatId}/markdown`;
								a.download = ""; /* A Content-Disposition filename from the server overrides the download attribute. */
								document.body.appendChild(a);
								a.click();
								a.remove();
							}}
							className={CTX_ITEM}
						>
							<FileDownIcon className={CTX_ICON} aria-hidden="true" />
							<CapLabel>Save as text file</CapLabel>
						</button>
						{chats?.find((c) => c.id === ctxChatId)?.archived ? (
							<button
								type="button"
								data-testid="ctx-archive"
								onClick={() => {
									setCtxChatId(null);
									void setArchived([ctxChatId], false);
								}}
								className={CTX_ITEM}
							>
								<ArchiveRestoreIcon className={CTX_ICON} aria-hidden="true" />
								<CapLabel>Unarchive</CapLabel>
							</button>
						) : (
							<button
								type="button"
								data-testid="ctx-archive"
								onClick={() => {
									setCtxChatId(null);
									void setArchived([ctxChatId], true);
								}}
								className={CTX_ITEM}
							>
								<ArchiveIcon className={CTX_ICON} aria-hidden="true" />
								<CapLabel>Archive</CapLabel>
							</button>
						)}
						<div className="mx-1 my-1 border-t border-border/60" aria-hidden="true" />
						<button
							type="button"
							data-testid="ctx-delete"
							onClick={() => {
								const target = chats?.find((c) => c.id === ctxChatId);
								if (target) setDeleting(target);
								setCtxChatId(null);
							}}
							className="flex items-center gap-2.5 rounded-sm px-2.5 py-1.5 text-left font-semibold text-miss transition-colors hover:bg-miss-soft"
						>
							<Trash2Icon className="size-3.5 shrink-0" aria-hidden="true" />
							<CapLabel>Delete</CapLabel>
						</button>
					</MenuShell>
				)}

				{deleting && <DeleteSessionDialog chat={deleting} onClose={() => setDeleting(null)} onDeleted={onDeleted} />}
				{bulkOpen && (
					<DeleteSessionsDialog
						open={bulkOpen}
						chats={selectedChats}
						onClose={() => setBulkOpen(false)}
						onDeleted={onBulkDeleted}
					/>
				)}
				{open && <SidebarResizer width={width} setWidth={setWidth} />}
			</aside>
		</>
	);
}

export function AppShell({ children }: { children: React.ReactNode }) {
	const pathname = usePathname();

	useEffect(() => {
		stopPageSpeech();
	}, [pathname]);

	if (pathname === "/pair" || pathname === "/login") return <>{children}</>;

	return (
		<SettingsDialogProvider>
			<JumpProvider>
				<SessionsSidebar />
				<div className="flex min-w-0 flex-1 flex-col">
					<PhraseLoopProvider>
						<VoiceSessionProvider>
							<main className="min-h-0 flex-1 overflow-y-auto [scrollbar-gutter:stable] has-[[data-own-scroll]]:[scrollbar-gutter:auto] [&_[data-own-scroll]]:h-full">
								<div className="lanna-drag sticky top-0 -mb-13 h-13" aria-hidden="true" />
								{children}
							</main>
						</VoiceSessionProvider>
					</PhraseLoopProvider>
				</div>
				<SelectionWordBankTrigger />
				<KeyboardShortcuts />
			</JumpProvider>
		</SettingsDialogProvider>
	);
}
