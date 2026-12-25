import type { Metadata, Viewport } from "next";
import { cookies, headers } from "next/headers";
import { THEME_COOKIE, themeFromCookie } from "@/lib/theme";
import { Fira_Sans, Geist, JetBrains_Mono } from "next/font/google";
import "./globals.css";
import { AppShell } from "@/components/app/app-shell";
import { SidebarProvider } from "@/components/sidebar";
import { NAV_GROUPS_COOKIE, parseNavGroups } from "@/lib/nav";
import { CHATS_HEIGHT_COOKIE, SIDEBAR_FOLDED_COOKIE, SIDEBAR_MAX, SIDEBAR_WIDTH_COOKIE } from "@/lib/sidebar-size";
import { readingSizeStyle } from "@/lib/reading-size";
import { activeLanguage, activeProfile, profileStatus, readSettings } from "@/src/server";
import { activeCourse } from "@/src/core";
import { BackgroundTasksProvider } from "@/components/background-tasks";
import { TaskNotice } from "@/components/task-notice";
import { ServerEventsProvider } from "@/components/server-events";
import UpdateBanner from "@/components/update-banner";
import { ThemeSync } from "@/components/quiet/theme-sync";
import { KeyboardFocusMode } from "@/components/keyboard-focus-mode";
import { OriginStamp } from "@/components/origin";
import { OutboxFlush } from "@/components/lesson/outbox-flush";
import { LanguageGoneNotice } from "@/components/language-gone-notice";
import { InstantNavigation } from "@/components/instant-navigation";
import { ReminderScheduler } from "@/components/notifications/reminder-scheduler";
import { AudioUnlock } from "@/components/audio-unlock-mount";
import { AlarmRuntime } from "@/components/alarm/alarm-runtime";

// next/font accepts only literal option values, so an option cannot switch between dev and production.
// The Next dev server does not preload fonts.
const geist = Geist({ subsets: ["latin", "latin-ext", "cyrillic"], variable: "--font-geist", display: "swap" });
const read = Fira_Sans({
	subsets: ["latin", "latin-ext", "cyrillic"],
	weight: ["400", "600"],
	style: ["normal", "italic"],
	variable: "--font-read",
	preload: false,
	display: "swap",
});
const mono = JetBrains_Mono({
	subsets: ["latin", "latin-ext", "cyrillic"],
	variable: "--font-jetbrains",
	preload: false,
});

// viewport-fit=cover is what lets the page run under a phone's notch or an iPad's rounded corners.
export async function generateViewport(): Promise<Viewport> {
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
	const jar = await cookies();
	const requestHeaders = await headers();
	const theme = themeFromCookie(jar.get(THEME_COOKIE)?.value);
	const authScreen = requestHeaders.get("x-lanna-auth-screen") === "1";
	const htmlClass = `${geist.variable} ${mono.variable} ${read.variable}${theme === "night" ? " dark" : ""}`;
	if (authScreen) {
		return (
			<html
				lang="en"
				className={htmlClass}
				data-theme={theme === "system" ? undefined : theme}
				suppressHydrationWarning
			>
				<body className="min-h-dvh antialiased">
					{children}
					<ThemeSync />
				</body>
			</html>
		);
	}
	const sidebarCollapsed = jar.get(SIDEBAR_FOLDED_COOKIE)?.value === "collapsed";
	const sidebarWidth = Number(jar.get(SIDEBAR_WIDTH_COOKIE)?.value) || SIDEBAR_MAX;
	const chatsHeight = Number(jar.get(CHATS_HEIGHT_COOKIE)?.value) || 0;
	const navGroups = parseNavGroups(jar.get(NAV_GROUPS_COOKIE)?.value);
	let readingSize: number | undefined;
	let initialAlarm: unknown = null;
	try {
		const record = readSettings();
		readingSize = record?.appearance?.readingSize;
		initialAlarm = record?.alarm ?? null;
	} catch {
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
	const course = activeCourse();
	return (
		<html
			lang="en"
			className={htmlClass}
			data-theme={theme === "system" ? undefined : theme}
			data-lanna-language={activeProfile()}
			style={readingSizeStyle(readingSize)}
			suppressHydrationWarning
		>
			<body className="min-h-dvh antialiased">
				{course && (
					<script
						id="lanna-course"
						dangerouslySetInnerHTML={{
							__html: `globalThis.__lannaCourse=${JSON.stringify(course).replace(/</g, "\\u003c")};`,
						}}
					/>
				)}
				<ServerEventsProvider>
					<SidebarProvider
						defaultCollapsed={sidebarCollapsed}
						defaultWidth={sidebarWidth}
						defaultChatsHeight={chatsHeight}
						defaultNavGroups={navGroups}
						initialProfile={initialProfile}
					>
						<BackgroundTasksProvider>
							<AppShell>{children}</AppShell>
							<TaskNotice />
							<LanguageGoneNotice />
						</BackgroundTasksProvider>
					</SidebarProvider>
					<ReminderScheduler />
				</ServerEventsProvider>
				<ThemeSync />
				<AudioUnlock />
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
