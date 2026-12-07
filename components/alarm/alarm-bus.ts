"use client";

import type { AlarmSettings, WakeAlarm } from "@/src/core";

const FIRED_SLOTS_KEY = "lanna:alarm-fired-slots";
const ACTIVE_ALARM_KEY = "lanna:alarm-active";
const MAX_FIRED_SLOTS = 64;

export interface ActiveAlarmSession {
	alarm: WakeAlarm;
	triggeredAt: number;
	testMode: boolean;
}

type TriggerListener = (session: ActiveAlarmSession) => void;
type SettingsListener = (settings: AlarmSettings) => void;

const triggerListeners = new Set<TriggerListener>();
const settingsListeners = new Set<SettingsListener>();

let cachedAlarmSettings: AlarmSettings | null = null;
let bedsideActiveCount = 0;

export function readFiredAlarmSlots(): string[] {
	if (typeof window === "undefined") return [];
	try {
		const raw = localStorage.getItem(FIRED_SLOTS_KEY);
		if (!raw) return [];
		const parsed: unknown = JSON.parse(raw);
		return Array.isArray(parsed) ? parsed.filter((entry): entry is string => typeof entry === "string") : [];
	} catch {
		return [];
	}
}

export function recordFiredAlarmSlot(slotKey: string): void {
	if (typeof window === "undefined") return;
	try {
		const current = readFiredAlarmSlots();
		if (current.includes(slotKey)) return;
		const next = [...current, slotKey].slice(-MAX_FIRED_SLOTS);
		localStorage.setItem(FIRED_SLOTS_KEY, JSON.stringify(next));
	} catch {
		// Ignore blocked storage.
	}
}

export function readActiveAlarmSession(): ActiveAlarmSession | null {
	if (typeof window === "undefined") return null;
	try {
		const raw = localStorage.getItem(ACTIVE_ALARM_KEY);
		if (!raw) return null;
		const parsed = JSON.parse(raw) as Partial<ActiveAlarmSession> | null;
		if (!parsed?.alarm || typeof parsed.alarm.id !== "string" || typeof parsed.alarm.time !== "string") {
			return null;
		}
		return {
			alarm: parsed.alarm,
			triggeredAt: typeof parsed.triggeredAt === "number" ? parsed.triggeredAt : Date.now(),
			testMode: parsed.testMode === true,
		};
	} catch {
		return null;
	}
}

export function writeActiveAlarmSession(session: ActiveAlarmSession | null): void {
	if (typeof window === "undefined") return;
	try {
		if (!session) localStorage.removeItem(ACTIVE_ALARM_KEY);
		else localStorage.setItem(ACTIVE_ALARM_KEY, JSON.stringify(session));
	} catch {
		// Ignore blocked storage.
	}
}

export function triggerWakeAlarm(alarm: WakeAlarm, options: { testMode?: boolean } = {}): void {
	const session: ActiveAlarmSession = {
		alarm,
		triggeredAt: Date.now(),
		testMode: options.testMode === true,
	};
	writeActiveAlarmSession(session);
	for (const listener of triggerListeners) listener(session);
}

export function subscribeAlarmTrigger(listener: TriggerListener): () => void {
	triggerListeners.add(listener);
	return () => triggerListeners.delete(listener);
}

export function publishAlarmSettings(settings: AlarmSettings): void {
	cachedAlarmSettings = settings;
	for (const listener of settingsListeners) listener(settings);
}

export function getCachedAlarmSettings(): AlarmSettings | null {
	return cachedAlarmSettings;
}

export function subscribeAlarmSettings(listener: SettingsListener): () => void {
	settingsListeners.add(listener);
	return () => settingsListeners.delete(listener);
}

export function setBedsideKeepAwake(active: boolean): void {
	bedsideActiveCount = Math.max(0, bedsideActiveCount + (active ? 1 : -1));
	syncDesktopKeepAwake();
}

export function syncDesktopKeepAwake(): void {
	if (typeof window === "undefined") return;
	const keepAwake = window.lanna?.alarm?.keepAwake;
	if (!keepAwake) return;
	if (bedsideActiveCount > 0) {
		void keepAwake("display").catch(() => {});
		return;
	}
	const hasEnabledAlarm = Boolean(cachedAlarmSettings?.alarms.some((alarm) => alarm.enabled));
	void keepAwake(hasEnabledAlarm ? "app" : "off").catch(() => {});
}
