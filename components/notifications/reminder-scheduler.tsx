"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef, useState, useCallback } from "react";
import { useServerPushSync } from "@/components/server-events";
import { useSettingsSaved } from "@/components/settings-signal";
import { shouldTriggerNudge, type ScheduledNudge, type NotificationSettings } from "@/src/core";
import { publishReminderSchedule } from "./notification-store.ts";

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
const VISIBILITY_REFRESH_MIN_GAP_MS = 60_000;

function getTodayKey(): string {
	return new Date().toISOString().slice(0, 10);
}

function getFiredSlotKeys(): string[] {
	if (typeof window === "undefined") return [];
	try {
		const key = `lanna:fired-nudges-${getTodayKey()}`;
		const raw = localStorage.getItem(key);
		return raw ? (JSON.parse(raw) as string[]) : [];
	} catch {
		return [];
	}
}

function recordFiredSlot(slotKey: string): void {
	if (typeof window === "undefined") return;
	try {
		const storageKey = `lanna:fired-nudges-${getTodayKey()}`;
		const current = getFiredSlotKeys();
		if (!current.includes(slotKey)) {
			current.push(slotKey);
			localStorage.setItem(storageKey, JSON.stringify(current));
		}
	} catch {
		// Storage unavailable in restricted browsing contexts.
	}
}

export function ReminderScheduler() {
	const [data, setData] = useState<ScheduleData | null>(null);
	const [bannerNudge, setBannerNudge] = useState<ScheduledNudge | null>(null);
	const dataRef = useRef<ScheduleData | null>(null);
	dataRef.current = data;
	const controllerRef = useRef<AbortController | null>(null);
	const lastFetchAtRef = useRef(0);

	useEffect(() => {
		const onBanner = (event: Event) => {
			const nudge = (event as CustomEvent<ScheduledNudge>).detail;
			if (nudge) setBannerNudge(nudge);
		};
		window.addEventListener("lanna:reminder-banner", onBanner);
		return () => window.removeEventListener("lanna:reminder-banner", onBanner);
	}, []);

	const refreshSchedule = useCallback(async () => {
		controllerRef.current?.abort();
		const controller = new AbortController();
		controllerRef.current = controller;
		lastFetchAtRef.current = Date.now();
		try {
			const timezoneOffset = new Date().getTimezoneOffset();
			const response = await fetch(`/api/reminders/schedule?tz=${timezoneOffset}`, {
				cache: "no-store",
				signal: controller.signal,
			});
			if (response.ok && !controller.signal.aborted) {
				const json = (await response.json()) as ScheduleData;
				publishReminderSchedule(json.schedule);
				setData(json);
			}
		} catch {
			// Offline resilience or abort on unmount.
		}
	}, []);

	useEffect(() => {
		const initialTimer = window.setTimeout(() => {
			void refreshSchedule();
		}, INITIAL_SCHEDULE_DELAY_MS);

		const onVisibilityChange = () => {
			if (
				document.visibilityState === "visible" &&
				Date.now() - lastFetchAtRef.current >= VISIBILITY_REFRESH_MIN_GAP_MS
			) {
				void refreshSchedule();
			}
		};
		document.addEventListener("visibilitychange", onVisibilityChange);

		return () => {
			window.clearTimeout(initialTimer);
			controllerRef.current?.abort();
			document.removeEventListener("visibilitychange", onVisibilityChange);
		};
	}, [refreshSchedule]);

	useServerPushSync("reminders-changed", () => void refreshSchedule(), {
		active: false,
		debounceMs: 300,
		resyncWhenIdle: false,
	});

	useSettingsSaved((section) => {
		if (section === "notifications") void refreshSchedule();
	});

	const hasActiveReminders = Boolean(data?.settings.enabled && data.schedule.length > 0);
	useEffect(() => {
		if (!hasActiveReminders) return;
		const timer = window.setInterval(() => {
			const current = dataRef.current;
			if (!current || !current.settings.enabled) return;

			const firedKeys = getFiredSlotKeys();
			const nudge = shouldTriggerNudge({
				nudges: current.schedule,
				firedKeys,
				now: new Date(),
				dailyGoal: current.dailyGoal,
				todayMinutes: current.todayMinutes,
			});

			if (nudge) {
				const slotKey = `${nudge.id}-${nudge.time}`;
				recordFiredSlot(slotKey);
				recordFiredSlot(nudge.time);

				if (current.settings.inAppBanner) setBannerNudge(nudge);
				void import("./notification-dispatcher.ts").then(({ dispatchReminderAlert }) => {
					dispatchReminderAlert({
						nudge,
						soundPreset: current.settings.soundPreset,
						systemNotification: current.settings.systemNotification,
						inAppBanner: current.settings.inAppBanner,
					});
				});
			}
		}, 30_000);

		return () => window.clearInterval(timer);
	}, [hasActiveReminders]);

	return bannerNudge ? <ReminderBanner initialNudge={bannerNudge} onDismiss={() => setBannerNudge(null)} /> : null;
}
