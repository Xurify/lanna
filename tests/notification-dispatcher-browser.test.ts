import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import type { ScheduledNudge } from "../src/core/index.ts";
import { patchGlobals } from "./helpers/globals.ts";

const instances: FakeNotification[] = [];
const assigned: string[] = [];
let focused = 0;

class FakeNotification {
	static permission: NotificationPermission = "granted";
	static requestPermission = async (): Promise<NotificationPermission> => "granted";
	title: string;
	options: NotificationOptions | undefined;
	onclick: (() => void) | null = null;
	constructor(title: string, options?: NotificationOptions) {
		this.title = title;
		this.options = options;
		instances.push(this);
	}
	closed = false;
	close(): void {
		this.closed = true;
	}
}

const local = new Map<string, string>();
const restoreGlobals = patchGlobals({
	localStorage: {
		getItem: (key: string) => local.get(key) ?? null,
		setItem: (key: string, value: string) => local.set(key, value),
	},
	Notification: FakeNotification,
	window: {
		Notification: FakeNotification,
		focus: () => focused++,
		location: { assign: (href: string) => assigned.push(href) },
	},
});
after(() => restoreGlobals());

const dispatcher = await import("../components/notifications/notification-dispatcher.ts");

const store = await import("../components/notifications/notification-store.ts");
const { setLanguageHidden } = await import("../components/hidden-languages.ts");

const nudge: ScheduledNudge = {
	id: "n1",
	time: "20:30",
	source: "scheduled",
	href: "/review",
	title: "Review due",
	message: "12 cards are due.",
};

describe("the renderer in a browser", () => {
	it("reads and asks for the Web Notification permission", async () => {
		assert.equal(dispatcher.getDesktopNotificationPermission(), "granted");
		assert.equal(await dispatcher.requestDesktopNotificationPermission(), "granted");
	});

	it("raises the alert through the Web Notification API and opens its link when clicked", async () => {
		await dispatcher.dispatchReminderAlert({
			nudge,
			soundPreset: "none",
			systemNotification: true,
			inAppBanner: false,
		});
		assert.equal(instances.length, 1);
		assert.equal(instances[0]!.title, "Review due");
		instances[0]!.onclick!();
		assert.equal(focused, 1);
		assert.deepEqual(assigned, ["/review"]);
	});

	it("hiding a language clears active alerts and suppresses the log, future slots and clicks", async () => {
		const hidden = { ...nudge, id: "hidden", languageId: "slovak", href: "/listen?count=5" };
		const visible = { ...nudge, id: "shown", languageId: "estonian", href: "/review?limit=8" };
		await dispatcher.dispatchReminderAlert({ nudge: hidden, soundPreset: "none", inAppBanner: false });
		const active = instances.at(-1)!;
		const before = instances.length;
		store.recordNotification(visible);
		store.publishReminderSchedule([hidden, visible]);
		setLanguageHidden("slovak", true);
		try {
			dispatcher.dismissHiddenAlerts();
			assert.equal(active.closed, true);
			active.onclick!();
			assert.equal(focused, 1);
			assert.deepEqual(
				store.readNotificationLog().map((entry) => entry.nudge.id),
				["shown"],
			);
			assert.deepEqual(store.readUpcomingReminders(new Date(2026, 11, 1, 9)), [visible]);
			await dispatcher.dispatchReminderAlert({ nudge: hidden, soundPreset: "none", inAppBanner: false });
			assert.equal(instances.length, before);
		} finally {
			setLanguageHidden("slovak", false);
		}
		assert.equal(store.readNotificationLog().filter((entry) => entry.nudge.id === "hidden").length, 1);
	});

	it("opens the exact planned link only after a successful language switch", async () => {
		const languages: string[] = [];
		const restore = patchGlobals({
			fetch: async (url: string, init: RequestInit) => {
				assert.equal(url, "/api/profile");
				const { active } = JSON.parse(String(init.body));
				languages.push(active);
				return Response.json({}, { status: active === "estonian" ? 200 : 400 });
			},
		});
		try {
			const href = "/review?limit=8&mode=baseline";
			const start = assigned.length;
			store.openNudge({ ...nudge, href, languageId: "estonian" });
			store.openNudge({ ...nudge, href, languageId: "removed" });
			store.openNudge({ ...nudge, href: "//example.org", languageId: "slovak" });
			await new Promise((resolve) => setImmediate(resolve));
			assert.deepEqual(languages, ["estonian", "removed"]);
			assert.deepEqual(assigned.slice(start), [href]);
		} finally {
			restore();
		}
	});
});
