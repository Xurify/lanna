import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { AlarmClockIcon, BellIcon, PanelLeftCloseIcon, PanelLeftOpenIcon, SettingsIcon } from "lucide-react";
import { toBlobs, useActivity } from "@/components/activity-dock";
import { getCachedAlarmSettings, subscribeAlarmSettings } from "@/components/alarm/alarm-bus";
import { ChatsSection } from "@/components/app/chats-section";
import { ResizeHandle } from "@/components/app/resize-handle";
import { LanguageSwitcher } from "@/components/language-switcher";
import { LannaAppIcon } from "@/components/lanna-mark";
import { useNotificationLog } from "@/components/notifications/notification-store";
import { preloadSettingsDialog, useSettingsDialog } from "@/components/settings/settings-context";
import { useSidebar } from "@/components/sidebar";
import { Button } from "@/components/ui/button";
import { CapLabel } from "@/components/ui/cap-label";
import { Hint } from "@/components/ui/hint";
import { rememberInCookie } from "@/lib/remember";
import { SIDEBAR_MAX, SIDEBAR_MIN, SIDEBAR_WIDTH_COOKIE, clampSidebarWidth } from "@/lib/sidebar-size";
import { cn } from "@/lib/utils";
import { nextAlarmOccurrence } from "@/src/core";

const NotificationsDialog = dynamic(
	() => import("@/components/notifications/notifications-dialog").then((module) => module.NotificationsDialog),
	{ ssr: false },
);
const ActivitySection = dynamic(
	() => import("@/components/activity-section").then((module) => module.ActivitySection),
	{ ssr: false },
);

const FOOTER_ROW =
	"flex h-9 w-full items-center gap-2.5 rounded-lg px-2.5 text-sm font-semibold text-ink-3 transition-colors hover:bg-accent hover:text-foreground aria-[current]:bg-accent aria-[current]:text-foreground";

export function AppSidebar() {
	const { open, phone, drawer, toggle, closeDrawer, width, setWidth, initialProfile } = useSidebar();
	const visible = phone ? drawer : open;
	const navRef = useRef<HTMLDivElement>(null);
	const { feed } = useActivity();
	const working = useMemo(() => feed.tasks.length > 0 || toBlobs(feed).length > 0, [feed]);

	useEffect(() => {
		if (!drawer) return;
		const onKeyDown = (event: KeyboardEvent) => {
			if (event.key === "Escape") closeDrawer();
		};
		window.addEventListener("keydown", onKeyDown);
		return () => window.removeEventListener("keydown", onKeyDown);
	}, [drawer, closeDrawer]);

	return (
		<>
			{drawer && <div className="lanna-fade fixed inset-0 z-40 bg-black/50" onClick={closeDrawer} aria-hidden="true" />}
			<aside
				data-sidebar=""
				style={{ "--sidebar-width": `${width}px` } as CSSProperties}
				className={cn(
					"sidebar-motion relative shrink-0 overflow-hidden duration-200",
					"phone:fixed phone:inset-y-0 phone:inset-s-0 phone:z-50",
					open ? "w-(--sidebar-width)" : "lanna-collapsed-col w-13",
					drawer ? "phone:w-72 phone:shadow-2xl" : "phone:w-0",
				)}
				onClick={(event) => {
					if (drawer && event.target instanceof Element && event.target.closest("a")) closeDrawer();
				}}
			>
				{!open && (
					<div
						className="lanna-drag lanna-side flex h-full flex-col bg-side items-center border-e pt-3 phone:hidden"
						data-testid="sidebar-folded"
					>
						<Hint label="Open sidebar" action="toggle-sidebar" side="right">
							<Button
								variant="ghost"
								size="icon"
								aria-label="Open sidebar"
								onClick={toggle}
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
						"lanna-side flex h-full w-(--sidebar-width) bg-side flex-col border-e",
						"phone:flex phone:w-72 phone:pt-[env(safe-area-inset-top)] phone:pb-[env(safe-area-inset-bottom)]",
						!open && "hidden",
					)}
				>
					<div className="lanna-drag lanna-lights-gutter flex items-center justify-between px-4 py-3">
						<Link
							href="/"
							aria-label="Lanna, home"
							className="lanna-no-drag -ms-1 flex h-9 items-center gap-2.5 rounded-md px-1 text-base font-extrabold tracking-tight"
						>
							<LannaAppIcon className="size-7 rounded-md" />
							<CapLabel>Lanna</CapLabel>
						</Link>
						<Hint label="Close sidebar" action="toggle-sidebar">
							<Button
								variant="ghost"
								size="icon"
								aria-label="Close sidebar"
								onClick={toggle}
								data-testid="sidebar-collapse"
								className="lanna-no-drag text-ink-3 hover:text-foreground"
							>
								<PanelLeftCloseIcon className="size-4" />
							</Button>
						</Hint>
					</div>
					<div ref={navRef} className="min-h-0 overflow-y-auto pt-1 [scrollbar-gutter:stable]">
						<LanguageSwitcher phone={phone} drawerOpen={drawer} initialProfile={initialProfile} />
					</div>
					<ChatsSection visible={visible} navRef={navRef} />
					{working && <ActivitySection />}
					<SidebarFooter />
				</div>
				{open && (
					<ResizeHandle
						axis="x"
						label="Sidebar width"
						testid="sidebar-resizer"
						value={width}
						min={SIDEBAR_MIN}
						max={SIDEBAR_MAX}
						measure={() => width}
						limit={clampSidebarWidth}
						onResize={setWidth}
						onSettle={(pixels) => rememberInCookie(SIDEBAR_WIDTH_COOKIE, pixels)}
						onReset={() => {
							setWidth(SIDEBAR_MAX);
							rememberInCookie(SIDEBAR_WIDTH_COOKIE, SIDEBAR_MAX);
						}}
						className="inset-y-0 inset-e-0 w-1.5 phone:hidden"
					/>
				)}
			</aside>
		</>
	);
}

function SidebarFooter() {
	const pathname = usePathname();
	const nextAlarm = useNextAlarm();
	const { open: openSettings } = useSettingsDialog();
	const { unread } = useNotificationLog();
	const [notificationsOpen, setNotificationsOpen] = useState(false);
	return (
		<div className="border-t border-border px-3 py-2">
			<Link
				href="/alarm"
				data-testid="alarm-entry"
				aria-current={pathname === "/alarm" ? "page" : undefined}
				className={FOOTER_ROW}
			>
				<AlarmClockIcon className="size-4.5" aria-hidden="true" />
				<CapLabel>Wake-up alarm</CapLabel>
				{nextAlarm && <CapLabel className="ms-auto text-xs tabular-nums text-teal">{nextAlarm}</CapLabel>}
			</Link>
			<button
				type="button"
				onClick={() => setNotificationsOpen(true)}
				data-testid="notifications-entry"
				className={FOOTER_ROW}
			>
				<BellIcon className="size-4.5" aria-hidden="true" />
				<CapLabel>Notifications</CapLabel>
				{unread > 0 && (
					<CapLabel className="ms-auto text-xs tabular-nums text-teal" aria-label={`${unread} new`}>
						{unread}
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
					className={FOOTER_ROW}
				>
					<SettingsIcon className="size-4.5" aria-hidden="true" />
					<CapLabel>Settings</CapLabel>
				</button>
			</Hint>
			{notificationsOpen && (
				<NotificationsDialog
					onClose={() => setNotificationsOpen(false)}
					onOpenSettings={() => openSettings("notifications")}
				/>
			)}
		</div>
	);
}

function nextAlarmTime(): string | null {
	const saved = getCachedAlarmSettings();
	return (saved && nextAlarmOccurrence(saved.alarms, new Date())?.alarm.time) ?? null;
}

function useNextAlarm(): string | null {
	const [time, setTime] = useState<string | null>(null);
	useEffect(() => {
		const update = () => setTime(nextAlarmTime());
		update();
		return subscribeAlarmSettings(update);
	}, []);
	return time;
}
