import type { Metadata, Viewport } from "next";
import { cookies } from "next/headers";
import { THEME_COOKIE, themeFromCookie } from "@/lib/theme";
import { Fira_Sans, Geist, JetBrains_Mono } from "next/font/google";
import "./globals.css";
import "./press.css";
import { AppShell, SidebarProvider } from "@/components/sidebar";
import { CHATS_HEIGHT_COOKIE, SIDEBAR_MAX, SIDEBAR_WIDTH_COOKIE } from "@/lib/sidebar-size";
import { appearanceVars, resolveAppearance } from "@/lib/appearance-vars";
import { activeLanguage, activeProfile, profileStatus, readSettingsRecord } from "@/src/server";
import { activeCourse, type AppearanceSettings } from "@/src/core";
import { ActivityProvider } from "@/components/activity-dock";
import { TaskNotice } from "@/components/task-notice";
import { ServerEventsProvider } from "@/components/server-events";
import { AppearanceProvider } from "@/components/settings/appearance";
import UpdateBanner from "@/components/update-banner";
import { ThemeSync } from "@/components/quiet/theme-sync";
import { KeyboardFocusMode } from "@/components/keyboard-focus-mode";
import { OriginStamp } from "@/components/origin";
import { OutboxFlush } from "@/components/lesson/outbox-flush";
import { LanguageGoneNotice } from "@/components/language-gone-notice";
import { InstantNavigation } from "@/components/instant-navigation";
import { ReminderScheduler } from "@/components/notifications/reminder-scheduler";
import { AlarmRuntime } from "@/components/alarm/alarm-runtime";

// Quiet tool (2026-11-02): one family, Geist, for the chrome and the prose;
// JetBrains Mono stays for code. latin-ext carries Slovak (ľ ĺ ŕ ť ď ô ä),
// cyrillic carries Russian.
// Geist is preloaded and the fallback is size-matched, so a late font swaps in without moving the text. (display: optional was tried: the dev server does not preload fonts, so it left whole page views in the fallback face, and next/font accepts only literal option values, so it cannot be limited to production.)
const geist = Geist({ subsets: ["latin", "latin-ext", "cyrillic"], variable: "--font-geist", display: "swap" });
// preload: false keeps the reading face off the first paint of pages that never use it.
const read = Fira_Sans({
	subsets: ["latin", "latin-ext", "cyrillic"],
	weight: ["400", "600"],
	style: ["normal", "italic"],
	variable: "--font-read",
	preload: false,
	display: "swap",
});
// Code only: not preloaded, so it never competes with Geist for the first paint.
const mono = JetBrains_Mono({
	subsets: ["latin", "latin-ext", "cyrillic"],
	variable: "--font-jetbrains",
	preload: false,
});

// Full-bleed on a notched phone or an iPad: the shell pads for the safe areas
// (components/sidebar.tsx), and the theme color
// paints the status bar. viewport-fit=cover is what lets the page run under it.
export async function generateViewport(): Promise<Viewport> {
	// An explicit Day or Night paints the status bar in that mode whatever the system is set to; "system" lets the system decide.
	const theme = themeFromCookie((await cookies()).get(THEME_COOKIE)?.value);
	const themeColor =
		theme === "day"
			? "#ffffff"
			: theme === "night"
				? "#101214"
				: [
						{ media: "(prefers-color-scheme: light)", color: "#ffffff" },
						{ media: "(prefers-color-scheme: dark)", color: "#101214" },
					];
	return {
		width: "device-width",
		initialScale: 1,
		viewportFit: "cover",
		themeColor,
		colorScheme: theme === "system" ? "light dark" : theme === "night" ? "dark" : "light",
	};
}

export const metadata: Metadata = {
	title: { default: "Lanna", template: "%s · Lanna" },
	applicationName: "Lanna",
	appleWebApp: { capable: true, title: "Lanna", statusBarStyle: "default" },
	// Next 16 emits the standard mobile-web-app-capable tag for capable: true;
	// iOS Safari still reads the Apple name to launch full screen, so both go out.
	other: { "apple-mobile-web-app-capable": "yes" },
	description: "A language tutor: lessons, spaced review, reading and speaking, kept on your own computer.",
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
	// The saved theme goes into the first HTML, so a Night learner never sees a Day frame (or the reverse) while the scripts load.
	const jar = await cookies();
	const theme = themeFromCookie(jar.get(THEME_COOKIE)?.value);
	const sidebarCollapsed = jar.get("lanna-sidebar")?.value === "collapsed";
	const sidebarWidth = Number(jar.get(SIDEBAR_WIDTH_COOKIE)?.value) || SIDEBAR_MAX;
	const chatsHeight = Number(jar.get(CHATS_HEIGHT_COOKIE)?.value) || 0;
	let appearance: AppearanceSettings | undefined;
	let initialAlarm: unknown = null;
	try {
		const record = readSettingsRecord();
		const appearanceRecord = record?.appearance;
		appearance =
			appearanceRecord && typeof appearanceRecord === "object" ? (appearanceRecord as AppearanceSettings) : undefined;
		initialAlarm = record?.alarm ?? null;
	} catch {
		appearance = undefined;
		initialAlarm = null;
	}
	let initialProfile = null;
	try {
		const status = profileStatus();
		initialProfile = { active: status.active, profiles: status.profiles };
	} catch {
		initialProfile = null;
	}
	const langCode = activeLanguage().code;
	const vars = appearanceVars(resolveAppearance(appearance));
	const course = activeCourse();
	return (
		<html
			lang="en"
			className={`${geist.variable} ${mono.variable} ${read.variable}${theme === "night" ? " dark" : ""}`}
			data-theme={theme === "system" ? undefined : theme}
			data-lanna-language={activeProfile()}
			style={vars as React.CSSProperties}
			suppressHydrationWarning
		>
			<body className="min-h-dvh antialiased">
				{course && (
					<script
						id="lanna-course"
						dangerouslySetInnerHTML={{
							__html: `globalThis.__lhCourse=${JSON.stringify(course).replace(/</g, "\\u003c")};`,
						}}
					/>
				)}
				<ServerEventsProvider>
					<AppearanceProvider initialDelta={appearance} initialLoaded>
						<SidebarProvider
							defaultCollapsed={sidebarCollapsed}
							defaultWidth={sidebarWidth}
							defaultChatsHeight={chatsHeight}
							initialProfile={initialProfile}
						>
							<ActivityProvider>
								<AppShell>{children}</AppShell>
								<TaskNotice />
								<LanguageGoneNotice />
							</ActivityProvider>
						</SidebarProvider>
					</AppearanceProvider>
					<ReminderScheduler />
				</ServerEventsProvider>
				<ThemeSync />
				<InstantNavigation />
				<KeyboardFocusMode />
				<OriginStamp />
				<OutboxFlush langCode={langCode} />
				<UpdateBanner />
				<AlarmRuntime initialAlarm={initialAlarm} />
			</body>
		</html>
	);
}
