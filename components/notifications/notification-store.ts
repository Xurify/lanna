"use client";

import { useEffect, useState } from "react";
import {
	appendNotification,
	nudgeTarget,
	parseNotificationLog,
	unreadNotifications,
	upcomingNudges,
	type LoggedNotification,
	type ScheduledNudge,
} from "@/src/core";
import { readHiddenLanguages, subscribeHiddenLanguages } from "@/components/hidden-languages";
import { switchLanguage } from "@/components/switch-language";

const LOG_KEY = "lanna:notification-log";
const SEEN_KEY = "lanna:notifications-seen-at";

const listeners = new Set<() => void>();

function readLog(): LoggedNotification[] {
	try {
		return parseNotificationLog(localStorage.getItem(LOG_KEY));
	} catch {
		return [];
	}
}

function readSeenAt(): number {
	try {
		return Number(localStorage.getItem(SEEN_KEY)) || 0;
	} catch {
		return 0;
	}
}

function announce(): void {
	for (const listener of listeners) listener();
}

export function isVisibleReminder(nudge: ScheduledNudge): boolean {
	if (nudge.source !== "scheduled" && nudge.source !== "smart_trend") return false;
	if (nudge.id === "test-alert") return !nudge.taskKind;
	const hidden = readHiddenLanguages();
	if (!hidden.length) return true;
	if (!nudge.languageId || hidden.includes(nudge.languageId)) return false;
	return Boolean(nudge.href) || !/^nudge-(sched|smart)-/.test(nudge.id);
}

export function recordNotification(nudge: ScheduledNudge): void {
	if (!isVisibleReminder(nudge)) return;
	try {
		localStorage.setItem(LOG_KEY, JSON.stringify(appendNotification(readLog(), nudge, Date.now())));
	} catch {
		return;
	}
	announce();
}

export function markNotificationsSeen(): void {
	try {
		localStorage.setItem(SEEN_KEY, String(Date.now()));
	} catch {
		return;
	}
	announce();
}

let reminderSchedule: readonly ScheduledNudge[] = [];

export function publishReminderSchedule(schedule: readonly ScheduledNudge[]): void {
	reminderSchedule = schedule;
	announce();
}

export function readUpcomingReminders(now: Date): ScheduledNudge[] {
	return upcomingNudges(reminderSchedule, now).filter(isVisibleReminder);
}

export function readNotificationLog(): LoggedNotification[] {
	return readLog().filter(({ nudge }) => isVisibleReminder(nudge));
}

export function subscribeToNotifications(listener: () => void): () => void {
	listeners.add(listener);
	const unsubscribe = subscribeHiddenLanguages(listener);
	window.addEventListener("storage", listener);
	return () => {
		unsubscribe();
		listeners.delete(listener);
		window.removeEventListener("storage", listener);
	};
}

export function useNotificationLog(): { log: LoggedNotification[]; unread: number } {
	const [state, setState] = useState<{ log: LoggedNotification[]; unread: number }>({ log: [], unread: 0 });

	useEffect(() => {
		const sync = () => {
			const log = readNotificationLog();
			setState({ log, unread: unreadNotifications(log, readSeenAt()) });
		};
		sync();
		return subscribeToNotifications(sync);
	}, []);

	return state;
}

export function openNudge(nudge: ScheduledNudge): void {
	const target = nudgeTarget(nudge);
	if (!target || !isVisibleReminder(nudge)) return;
	if (nudge.languageId) {
		void switchLanguage(nudge.languageId, nudge.languageName ?? nudge.languageId, target).catch(() => {});
		return;
	}
	window.location.assign(target);
}
