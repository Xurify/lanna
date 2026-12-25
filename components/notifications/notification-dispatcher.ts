// In Electron, Chromium reports Notification.permission as 'denied' and the constructor errors,
// even when the shell grants permission (measured on Electron 45, Windows).

import type { ScheduledNudge, NotificationSoundPreset } from "@/src/core";
import { playReminderSound } from "./reminder-sound.ts";
import { isVisibleReminder, openNudge, readNotificationLog, recordNotification } from "./notification-store.ts";
import { readHiddenLanguages } from "@/components/hidden-languages";

interface DesktopNotifications {
	notify: (payload: { id: string; title: string; body: string; languageId?: string }) => Promise<boolean>;
	dismissHidden?: (hidden: readonly string[]) => Promise<void>;
	onOpen?: (cb: (id: string) => void) => () => void;
}

function desktopNotifications(): DesktopNotifications | null {
	if (typeof window === "undefined") return null;
	return window.lanna?.notifications ?? null;
}

function isDesktopNotificationSupported(): boolean {
	return typeof window !== "undefined" && "Notification" in window;
}

export function getDesktopNotificationPermission(): NotificationPermission | "unsupported" {
	if (desktopNotifications()) return "granted";
	if (!isDesktopNotificationSupported()) return "unsupported";
	return Notification.permission;
}

export async function requestDesktopNotificationPermission(): Promise<NotificationPermission> {
	if (desktopNotifications()) return "granted";
	if (!isDesktopNotificationSupported()) return "denied";
	try {
		return await Notification.requestPermission();
	} catch {
		return "denied";
	}
}

const pendingDesktopNudges = new Map<string, ScheduledNudge>();
let desktopClicksBound = false;

const browserAlerts = new Map<Notification, ScheduledNudge>();

export function dismissHiddenAlerts(): void {
	for (const [notification, nudge] of browserAlerts) {
		if (!isVisibleReminder(nudge)) {
			notification.close();
			browserAlerts.delete(notification);
		}
	}
	for (const [id, nudge] of pendingDesktopNudges) {
		if (!isVisibleReminder(nudge)) pendingDesktopNudges.delete(id);
	}
	void desktopNotifications()
		?.dismissHidden?.(readHiddenLanguages())
		.catch(() => {});
}

export function bindDesktopClicks(): void {
	const desktop = desktopNotifications();
	if (!desktop || desktopClicksBound || !desktop.onOpen) return;
	desktopClicksBound = true;
	desktop.onOpen((id) => {
		const nudge = pendingDesktopNudges.get(id) ?? readNotificationLog().find((entry) => entry.nudge.id === id)?.nudge;
		if (!nudge) return;
		pendingDesktopNudges.delete(id);
		openNudge(nudge);
	});
}

interface DispatchAlertOptions {
	nudge: ScheduledNudge;
	soundPreset?: NotificationSoundPreset;
	systemNotification?: boolean;
	inAppBanner?: boolean;
	onActionClick?: () => void;
}

export async function dispatchReminderAlert(options: DispatchAlertOptions): Promise<void> {
	const { nudge, soundPreset = "chime", systemNotification = true, inAppBanner = true, onActionClick } = options;

	if (!isVisibleReminder(nudge)) return;
	recordNotification(nudge);

	void playReminderSound(soundPreset).catch(() => {});
	if (inAppBanner && typeof window !== "undefined") {
		window.dispatchEvent(new CustomEvent("lanna:reminder-banner", { detail: nudge }));
	}

	if (!systemNotification) return;

	const desktop = desktopNotifications();
	if (desktop) {
		pendingDesktopNudges.set(nudge.id, nudge);
		bindDesktopClicks();
		await desktop.notify({
			id: nudge.id,
			title: nudge.title,
			body: nudge.message,
			...(nudge.languageId && { languageId: nudge.languageId }),
		});
		return;
	}

	if (isDesktopNotificationSupported() && Notification.permission === "granted") {
		try {
			const notification = new Notification(nudge.title, {
				body: nudge.message,
				icon: "/favicon.ico",
				tag: nudge.id,
				silent: true,
			});
			browserAlerts.set(notification, nudge);
			notification.onclose = () => browserAlerts.delete(notification);
			notification.onclick = () => {
				if (!isVisibleReminder(nudge)) return;
				window.focus();
				notification.close();
				if (onActionClick) onActionClick();
				else openNudge(nudge);
			};
		} catch {}
	}
}

if (typeof window !== "undefined") {
	(window as unknown as { __lannaDispatchReminderAlert?: typeof dispatchReminderAlert }).__lannaDispatchReminderAlert =
		dispatchReminderAlert;
}
