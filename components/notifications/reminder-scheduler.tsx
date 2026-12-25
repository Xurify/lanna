"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef, useState, useCallback } from "react";
import { useServerRefresh } from "@/components/server-events";
import { useSettingsSaved } from "@/components/settings-signal";
import { deviceLanguageQuery, readHiddenLanguages, subscribeHiddenLanguages } from "@/components/hidden-languages";
import { dayKey, shouldTriggerNudge, type ScheduledNudge, type NotificationSettings } from "@/src/core";
import { isVisibleReminder, publishReminderSchedule } from "./notification-store.ts";

const ReminderBanner = dynamic(() => import("./reminder-banner.tsx").then((module) => module.ReminderBanner), {
	ssr: false,
});

interface ScheduleData {
	settings: NotificationSettings;
	schedule: ScheduledNudge[];
	todayMinutes: number;
	dailyGoal: number;
}

const INITIAL_SCHEDULE_DELAY_MS = 3_000;
const RETRY_MS = 15_000;

let lastFired: { day: string; time: string } | null = null;

function getFiredSlotKeys(): string[] {
	if (typeof window === "undefined") return [];
	try {
		const key = `lanna:fired-nudges-${dayKey(new Date())}`;
		const raw = localStorage.getItem(key);
		const keys: unknown = raw && JSON.parse(raw);
		return Array.isArray(keys) ? keys : [];
	} catch {
		return [];
	}
}

function recordFiredSlot(slotKey: string): void {
	if (typeof window === "undefined") return;
	try {
		const storageKey = `lanna:fired-nudges-${dayKey(new Date())}`;
		const current = getFiredSlotKeys();
		if (!current.includes(slotKey)) {
			current.push(slotKey);
			localStorage.setItem(storageKey, JSON.stringify(current));
		}
	} catch {
		// Reading localStorage can throw in restricted browsing contexts where storage is blocked.
	}
}

function dueReminder(data: ScheduleData, now: Date): ScheduledNudge | null {
	if (!data.settings.enabled || !data.schedule.length) return null;
	const firedKeys = getFiredSlotKeys();
	if (lastFired?.day === dayKey(now)) firedKeys.push(lastFired.time);
	return shouldTriggerNudge({
		nudges: data.schedule,
		firedKeys,
		now,
		dailyGoal: data.dailyGoal,
		todayMinutes: data.todayMinutes,
	});
}

export function ReminderScheduler() {
	const [bannerNudge, setBannerNudge] = useState<ScheduledNudge | null>(null);
	const dismiss = useCallback(() => setBannerNudge(null), []);
	const cached = useRef<{ day: string; data: ScheduleData } | null>(null);
	const pending = useRef<AbortController | null>(null);

	const refreshSchedule = useCallback(async () => {
		pending.current?.abort();
		const controller = new AbortController();
		pending.current = controller;
		const now = new Date();
		const day = dayKey(now);
		const hidden = readHiddenLanguages();
		const query = deviceLanguageQuery({ tz: String(now.getTimezoneOffset()), scheduleOnly: "1" }, hidden);
		const stale = () => controller.signal.aborted || hidden !== readHiddenLanguages() || day !== dayKey(new Date());
		try {
			const response = await fetch(`/api/reminders/schedule?${query}`, {
				cache: "no-store",
				signal: AbortSignal.any([controller.signal, AbortSignal.timeout(20_000)]),
			});
			if (!response.ok) throw new Error("Could not load reminders");
			const data = (await response.json()) as ScheduleData;
			if (stale()) return;
			cached.current = { day, data };
			publishReminderSchedule(data.schedule);
			setBannerNudge((current) =>
				current &&
				(current.id === "test-alert" ||
					data.schedule.some(
						(nudge) =>
							`${day}-${nudge.id}` === current.id &&
							nudge.languageId === current.languageId &&
							nudge.href === current.href,
					))
					? current
					: null,
			);
			if (!dueReminder(data, new Date())) return;

			const { dispatchReminderAlert } = await import("./notification-dispatcher.ts");
			if (stale()) return;
			const nudge = dueReminder(data, new Date());
			if (!nudge || !isVisibleReminder(nudge)) return;
			lastFired = { day, time: nudge.time };
			recordFiredSlot(nudge.time);
			void dispatchReminderAlert({
				nudge: { ...nudge, id: `${day}-${nudge.id}` },
				soundPreset: data.settings.soundPreset,
				systemNotification: data.settings.systemNotification,
				inAppBanner: data.settings.inAppBanner,
			}).catch(() => {});
		} catch {
			if (stale()) return;
			cached.current = null;
			setBannerNudge(null);
			publishReminderSchedule([]);
		} finally {
			if (pending.current === controller) pending.current = null;
		}
	}, []);

	useEffect(() => {
		const onBanner = (event: Event) => {
			const nudge = (event as CustomEvent<ScheduledNudge>).detail;
			if (nudge && isVisibleReminder(nudge)) setBannerNudge(nudge);
		};
		const onVisibilityChange = () => {
			if (document.visibilityState === "visible") void refreshSchedule();
		};
		const onHiddenChange = () => {
			dismiss();
			publishReminderSchedule([]);
			void import("./notification-dispatcher.ts").then(({ dismissHiddenAlerts }) => dismissHiddenAlerts());
			void refreshSchedule();
		};
		if (window.lanna?.notifications) {
			void import("./notification-dispatcher.ts").then(({ bindDesktopClicks, dismissHiddenAlerts }) => {
				bindDesktopClicks();
				dismissHiddenAlerts();
			});
		}
		const unsubscribe = subscribeHiddenLanguages(onHiddenChange);
		const onPractice = () => void refreshSchedule();
		window.addEventListener("lanna:review-changed", onPractice);
		window.addEventListener("lanna:reminder-banner", onBanner);
		document.addEventListener("visibilitychange", onVisibilityChange);
		const initialTimer = window.setTimeout(() => {
			if (!cached.current && !pending.current) void refreshSchedule();
		}, INITIAL_SCHEDULE_DELAY_MS);
		const timer = window.setInterval(() => {
			if (pending.current) return;
			const current = cached.current;
			const now = new Date();
			if (!current || current.day !== dayKey(now) || dueReminder(current.data, now)) void refreshSchedule();
		}, RETRY_MS);
		return () => {
			unsubscribe();
			window.clearTimeout(initialTimer);
			window.clearInterval(timer);
			pending.current?.abort();
			pending.current = null;
			window.removeEventListener("lanna:review-changed", onPractice);
			window.removeEventListener("lanna:reminder-banner", onBanner);
			document.removeEventListener("visibilitychange", onVisibilityChange);
		};
	}, [dismiss, refreshSchedule]);

	useServerRefresh("reminders-changed", () => void refreshSchedule(), { alwaysOnReconnect: true });
	useSettingsSaved((section) => {
		if (section === "notifications") void refreshSchedule();
	});

	return bannerNudge ? <ReminderBanner initialNudge={bannerNudge} onDismiss={dismiss} /> : null;
}
