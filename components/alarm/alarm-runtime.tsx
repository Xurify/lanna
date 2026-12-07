"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useRef, useState } from "react";
import { alarmSlotKey, findDueAlarm, sanitizeAlarmSettings, type AlarmSettings } from "@/src/core";
import { useSettingsSaved } from "@/components/settings-signal";
import {
	publishAlarmSettings,
	readActiveAlarmSession,
	readFiredAlarmSlots,
	recordFiredAlarmSlot,
	subscribeAlarmTrigger,
	syncDesktopKeepAwake,
	writeActiveAlarmSession,
	type ActiveAlarmSession,
} from "./alarm-bus.ts";

const AlarmOverlay = dynamic(() => import("./alarm-overlay.tsx").then((module) => module.AlarmOverlay), {
	ssr: false,
});

export function AlarmRuntime({ initialAlarm }: { initialAlarm?: unknown }) {
	const [settings, setSettings] = useState<AlarmSettings>(() => sanitizeAlarmSettings(initialAlarm));
	const [activeSession, setActiveSession] = useState<ActiveAlarmSession | null>(null);
	const settingsRef = useRef<AlarmSettings>(settings);
	settingsRef.current = settings;
	const activeSessionRef = useRef<ActiveAlarmSession | null>(activeSession);
	activeSessionRef.current = activeSession;

	const fetchAlarmSettings = useCallback(async () => {
		try {
			const response = await fetch("/api/settings", { cache: "no-store" });
			if (!response.ok) return;
			const payload = (await response.json()) as { settings?: { alarm?: unknown } };
			const next = sanitizeAlarmSettings(payload.settings?.alarm);
			setSettings(next);
			publishAlarmSettings(next);
			syncDesktopKeepAwake();
		} catch {
			// Offline or startup race: retry on visibility change or next settings save.
		}
	}, []);

	useEffect(() => {
		publishAlarmSettings(settingsRef.current);
		syncDesktopKeepAwake();

		const restored = readActiveAlarmSession();
		if (restored) {
			setActiveSession(restored);
		}
		if (initialAlarm === undefined) {
			void fetchAlarmSettings();
		}

		const unsubscribeTrigger = subscribeAlarmTrigger((session) => {
			setActiveSession(session);
			void window.lanna?.alarm
				?.ring({
					title: session.alarm.label || "Wake-up alarm",
					body: `Get ${session.alarm.requiredCorrect} retrieval reps right to turn off the alarm.`,
				})
				.catch(() => {});
		});

		const onVisibilityChange = () => {
			if (document.visibilityState === "visible") {
				void fetchAlarmSettings();
			}
		};
		document.addEventListener("visibilitychange", onVisibilityChange);

		return () => {
			unsubscribeTrigger();
			document.removeEventListener("visibilitychange", onVisibilityChange);
		};
	}, [fetchAlarmSettings, initialAlarm]);

	useSettingsSaved((section) => {
		if (section === "alarm") void fetchAlarmSettings();
	});

	const hasAlarms = settings.alarms.length > 0;
	useEffect(() => {
		if (!hasAlarms) return;
		const timer = setInterval(() => {
			if (activeSessionRef.current) return;
			const current = settingsRef.current;
			if (!current.alarms.length) return;
			const now = new Date();
			const due = findDueAlarm(current.alarms, readFiredAlarmSlots(), now);
			if (!due) return;

			recordFiredAlarmSlot(alarmSlotKey(due, now));
			const session: ActiveAlarmSession = {
				alarm: due,
				triggeredAt: now.getTime(),
				testMode: false,
			};
			writeActiveAlarmSession(session);
			setActiveSession(session);
			void window.lanna?.alarm
				?.ring({
					title: due.label || "Wake-up alarm",
					body: `Get ${due.requiredCorrect} retrieval reps right to turn off the alarm.`,
				})
				.catch(() => {});
		}, 1000);

		return () => clearInterval(timer);
	}, [hasAlarms]);

	const handleDismiss = useCallback(() => {
		writeActiveAlarmSession(null);
		setActiveSession(null);
		void window.lanna?.alarm?.stop?.().catch(() => {});
	}, []);

	if (!activeSession) return null;

	return (
		<AlarmOverlay
			key={`${activeSession.alarm.id}-${activeSession.triggeredAt}`}
			session={activeSession}
			emergencyHoldSeconds={settings.emergencyHoldSeconds}
			idleReRingSeconds={settings.idleReRingSeconds}
			onDismiss={handleDismiss}
		/>
	);
}
