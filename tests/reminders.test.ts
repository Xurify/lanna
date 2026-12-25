import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { patchEnv } from "./helpers/globals.ts";
import {
	isValidTimeString,
	normalizeTimeString,
	analyzeStudyTrends,
	pickNextOptimalTask,
	buildDailyNudges,
	shouldTriggerNudge,
	DEFAULT_NOTIFICATION_SETTINGS,
	type NotificationSettings,
	type DayLog,
	type PlanTaskItem,
	readUserSettings,
	readNotificationSettings,
} from "../src/core/index.ts";

test("time string validation and normalization", () => {
	assert.equal(isValidTimeString("09:00"), true);
	assert.equal(isValidTimeString("9:00"), true);
	assert.equal(isValidTimeString("23:59"), true);
	assert.equal(isValidTimeString("0:00"), true);
	assert.equal(isValidTimeString("00:00"), true);

	assert.equal(isValidTimeString("24:00"), false);
	assert.equal(isValidTimeString("12:60"), false);
	assert.equal(isValidTimeString("noon"), false);
	assert.equal(isValidTimeString(""), false);
	assert.equal(isValidTimeString("12"), false);

	assert.equal(normalizeTimeString("9:05"), "09:05");
	assert.equal(normalizeTimeString("09:05"), "09:05");
	assert.equal(normalizeTimeString("14:30"), "14:30");
});

test("study trends analysis with empty or sparse history", () => {
	const emptyDays: DayLog[] = [];
	const trends = analyzeStudyTrends(emptyDays);

	assert.equal(trends.totalSessions, 0);
	assert.equal(trends.peakHour, null);
	assert.deepEqual(trends.suggestedTimes, []);
	assert.ok(!trends.summary.includes("09:00"));
});

test("study trends analysis extracts peak hours and habit clusters", () => {
	const sampleDays: DayLog[] = [
		{
			day: "2026-11-01",
			entries: [
				{ at: "2026-11-01T09:10:00Z", time: "09:10", kind: "blitz", title: "Blitz", line: "done" },
				{ at: "2026-11-01T09:35:00Z", time: "09:35", kind: "words", title: "Words", line: "done" },
			],
			rules: [],
			words: [],
			mistakes: [],
			strands: { minutes: {} as any, total: 35, estimated: 35 },
			also: [],
		},
		{
			day: "2026-11-02",
			entries: [
				{ at: "2026-11-02T09:05:00Z", time: "09:05", kind: "lesson", title: "Lesson", line: "done" },
				{ at: "2026-11-02T20:15:00Z", time: "20:15", kind: "listen", title: "Listen", line: "done" },
			],
			rules: [],
			words: [],
			mistakes: [],
			strands: { minutes: {} as any, total: 55, estimated: 55 },
			also: [],
		},
		{
			day: "2026-11-03",
			entries: [
				{ at: "2026-11-03T09:20:00Z", time: "09:20", kind: "blitz", title: "Blitz", line: "done" },
				{ at: "2026-11-03T20:30:00Z", time: "20:30", kind: "review", title: "Review", line: "done" },
			],
			rules: [],
			words: [],
			mistakes: [],
			strands: { minutes: {} as any, total: 40, estimated: 40 },
			also: [],
		},
	];

	const trends = analyzeStudyTrends(sampleDays);
	assert.equal(trends.totalSessions, 6);
	assert.equal(trends.peakHour, 9);
	assert.ok(trends.suggestedTimes.includes("09:00"));
	assert.ok(trends.suggestedTimes.includes("20:00"));
	assert.ok(trends.summary.includes("09:00"));
});

test("optimal task picker matches time of day circadian windows", () => {
	const tasks: PlanTaskItem[] = [
		{ id: "1", title: "Morning Vocabulary Blitz", kind: "words", done: false },
		{ id: "2", title: "Grammar Cases Deep Dive", kind: "lesson", done: false },
		{ id: "3", title: "Evening Audio Comprehension", kind: "listen", done: false },
	];

	// Morning (hour 8) -> words task
	const morningTask = pickNextOptimalTask(tasks, 8);
	assert.equal(morningTask?.kind, "words");

	// Midday/Afternoon (hour 14) -> lesson task
	const afternoonTask = pickNextOptimalTask(tasks, 14);
	assert.equal(afternoonTask?.kind, "lesson");

	// Evening (hour 20) -> listen task
	const eveningTask = pickNextOptimalTask(tasks, 20);
	assert.equal(eveningTask?.kind, "listen");
});

test("buildDailyNudges returns empty when goal is already completed", () => {
	const settings: NotificationSettings = {
		...DEFAULT_NOTIFICATION_SETTINGS,
		enabled: true,
		times: ["09:00", "18:00"],
	};

	const nudges = buildDailyNudges({
		settings,
		dailyGoal: 20,
		todayMinutes: 25, // Goal met
	});

	assert.equal(nudges.length, 0);
});

test("buildDailyNudges only adds extra reminders when enabled and supported by practice history", () => {
	const settings: NotificationSettings = {
		...DEFAULT_NOTIFICATION_SETTINGS,
		enabled: true,
		times: ["10:00"],
		smartAutoNudge: true,
		autoScheduleTasks: true,
	};

	const trends = {
		peakHour: 15,
		peakHours: [15],
		hourlyDistribution: new Array(24).fill(0),
		totalSessions: 10,
		suggestedTimes: ["15:00"],
		summary: "Active at 15:00",
	};

	const tasks: PlanTaskItem[] = [
		{ id: "t1", title: "Flashcard Sprint", kind: "blitz", done: false },
		{ id: "t2", title: "Conversation Scene", kind: "lesson", done: false },
	];

	const nudges = buildDailyNudges({
		settings,
		trends,
		dailyGoal: 30,
		todayMinutes: 10,
		tasks,
	});

	const explicitOnly = { ...settings, smartAutoNudge: false };
	assert.deepEqual(
		buildDailyNudges({ settings: explicitOnly, tasks, trends }).map((item) => item.time),
		["10:00"],
	);
	assert.deepEqual(
		buildDailyNudges({ settings, tasks, trends: analyzeStudyTrends([]) }).map((item) => item.time),
		["10:00"],
	);
	assert.deepEqual(buildDailyNudges({ settings: DEFAULT_NOTIFICATION_SETTINGS, tasks, trends }), []);
	assert.equal(nudges.length, 2);
	assert.ok(nudges.some((n) => n.time === "10:00" && n.source === "scheduled"));
	assert.ok(nudges.some((n) => n.time === "15:00" && n.source === "smart_trend"));

	const morningNudge = nudges.find((n) => n.time === "10:00");
	assert.ok(morningNudge?.taskTitle);
});

test("shouldTriggerNudge fires on match and prevents duplicate firing", () => {
	const now = new Date("2026-11-09T09:15:00");
	const nudges = [
		{
			id: "n1",
			time: "09:15",
			source: "scheduled" as const,
			title: "Practice Time",
			message: "Let's learn!",
		},
		{
			id: "n2",
			time: "18:00",
			source: "scheduled" as const,
			title: "Evening Review",
			message: "Review words",
		},
	];

	// Not fired yet
	const firedNudge = shouldTriggerNudge({
		nudges,
		firedKeys: [],
		now,
		dailyGoal: 20,
		todayMinutes: 5,
	});
	assert.ok(firedNudge);
	assert.equal(firedNudge?.id, "n1");

	// Once recorded as fired, does not fire again
	const suppressedNudge = shouldTriggerNudge({
		nudges,
		firedKeys: ["n1-09:15"],
		now,
		dailyGoal: 20,
		todayMinutes: 5,
	});
	assert.equal(suppressedNudge, null);

	// If goal reached in the meantime, does not fire
	const goalMetNudge = shouldTriggerNudge({
		nudges,
		firedKeys: [],
		now,
		dailyGoal: 20,
		todayMinutes: 25,
	});
	assert.equal(goalMetNudge, null);
});

test("readUserSettings handles notifications section strictly", () => {
	const raw = {
		version: 1,
		notifications: {
			enabled: true,
			times: ["08:30", "bad_time", "19:45"],
			soundPreset: "bell",
			customSoundName: "my-chime.wav",
			inAppBanner: true,
			systemNotification: false,
			smartAutoNudge: true,
			autoScheduleTasks: true,
			aiAssisted: true,
			unknownExtraKey: 123,
		},
	};

	const sanitized = readUserSettings(raw);
	assert.ok(sanitized?.notifications);
	assert.equal(sanitized.notifications.enabled, true);
	// Bad time dropped, valid times normalized
	assert.deepEqual(sanitized.notifications.times, ["08:30", "19:45"]);
	assert.equal(sanitized.notifications.soundPreset, "bell");
	assert.equal(sanitized.notifications.customSoundName, "my-chime.wav");
	assert.equal(sanitized.notifications.systemNotification, false);
	assert.equal(sanitized.notifications.smartAutoNudge, false);
	assert.equal(sanitized.notifications.aiAssisted, true);

	// Invalid sound preset falls back to default "chime"
	const badPreset = readUserSettings({
		version: 1,
		notifications: {
			soundPreset: "invalid_horn",
		},
	});
	assert.equal(badPreset?.notifications?.soundPreset, "chime");
});

test("parseNotificationSettingsBody accepts valid partial and full bodies", async () => {
	const { parseNotificationSettingsBody } = await import("../src/server/settings-sections.ts");

	const partial = parseNotificationSettingsBody({ enabled: true });
	assert.ok(partial.ok);
	assert.equal(partial.settings.smartAutoNudge, false);
	assert.deepEqual(partial.settings.times, []);
	const res = parseNotificationSettingsBody({
		enabled: true,
		times: ["07:30", "21:00"],
		soundPreset: "harp",
		customSoundName: "harp.mp3",
		inAppBanner: true,
		systemNotification: true,
		smartAutoNudge: true,
		autoScheduleTasks: true,
		aiAssisted: false,
	});

	assert.equal(res.ok, true);
	if (res.ok) {
		assert.equal(res.settings.enabled, true);
		assert.deepEqual(res.settings.times, ["07:30", "21:00"]);
		assert.equal(res.settings.soundPreset, "harp");
		assert.equal(res.settings.customSoundName, "harp.mp3");
		assert.equal(readUserSettings({ notifications: res.settings })?.notifications?.smartAutoNudge, true);
	}

	// Invalid input format returns { ok: false, error: ... }
	assert.equal(parseNotificationSettingsBody(null).ok, false);
	assert.equal(parseNotificationSettingsBody("not-an-object").ok, false);
	assert.equal(parseNotificationSettingsBody({ times: "not-an-array" }).ok, false);
	assert.equal(parseNotificationSettingsBody({ soundPreset: "invalid-preset" }).ok, false);
});

test("buildDailyNudges handles multi-language day split across all languages", () => {
	const settings = {
		enabled: true,
		times: ["09:00", "14:00", "18:30"],
		soundPreset: "chime" as const,
		inAppBanner: true,
		systemNotification: true,
		smartAutoNudge: false,
		autoScheduleTasks: true,
		aiAssisted: false,
	};

	// Mimics the user's "Split the day": 210 min total across Slovak (90m), Estonian (61m), Russian (59m)
	const languages = [
		{
			id: "slovak",
			english: "Slovak",
			endonym: "Slovenčina",
			running: true,
			minutes: 90,
			practiced: 1, // 89 min remaining
			setUp: true,
			tasks: [{ id: "slovak-review", kind: "review", title: "Review", durationMinutes: 8, done: false }],
		},
		{
			id: "estonian",
			english: "Estonian",
			endonym: "Eesti",
			running: false,
			minutes: 61,
			practiced: 0, // 61 min remaining
			setUp: true,
			tasks: [{ id: "eesti-words", kind: "words", title: "Word Bank", durationMinutes: 10, done: false }],
		},
		{
			id: "russian",
			english: "Russian",
			endonym: "Русский",
			running: false,
			minutes: 59,
			practiced: 0, // 59 min remaining
			setUp: true,
			tasks: [{ id: "russian-lesson", kind: "lesson", title: "Grammar Unit", durationMinutes: 15, done: false }],
		},
	];

	const nudges = buildDailyNudges({
		settings,
		languages,
	});

	assert.equal(nudges.length, 3);
	const languageIds = nudges.map((n) => n.languageId).filter(Boolean);
	assert.ok(languageIds.includes("slovak"));
	assert.ok(languageIds.includes("estonian"));
	assert.ok(languageIds.includes("russian"));

	const completedLanguages = languages.map((l) => ({ ...l, practiced: l.minutes }));
	const completedNudges = buildDailyNudges({
		settings,
		languages: completedLanguages,
	});
	assert.equal(completedNudges.length, 0);
});

test("each configured language stops at its own minutes or final task, including an empty plan", () => {
	const settings = { ...DEFAULT_NOTIFICATION_SETTINGS, times: ["20:30", "9:00", "09:00"] };
	const task = { id: "review", title: "Review", href: "/review?limit=8&mode=baseline", done: false };
	const language = {
		id: "slovak",
		english: "Slovak",
		endonym: "Slovenčina",
		setUp: true,
		minutes: 15,
		practiced: 1,
		tasks: [task],
	};
	const skipped = [
		{ ...language, setUp: false },
		{ ...language, practiced: 100 },
		{ ...language, tasks: [{ ...task, done: true }] },
		{ ...language, tasks: [] },
	];
	assert.deepEqual(buildDailyNudges({ settings, languages: [], tasks: [task] }), []);
	assert.deepEqual(buildDailyNudges({ settings, languages: skipped, tasks: [task] }), []);
	assert.deepEqual(buildDailyNudges({ settings, tasks: [{ ...task, done: true }] }), []);
	const remaining = { ...language, id: "estonian", english: "Estonian", endonym: "Eesti" };
	const schedule = buildDailyNudges({ settings, languages: [...skipped, remaining] });
	assert.deepEqual(
		schedule.map((nudge) => nudge.time),
		["09:00", "20:30"],
	);
	for (const nudge of schedule) {
		assert.equal(nudge.languageId, "estonian");
		assert.equal(nudge.href, task.href);
		assert.equal(nudge.source, "scheduled");
		assert.doesNotMatch(nudge.title + nudge.message, /streak|midnight|deadline|slovak/i);
	}
});

test("extra reminders retain the selected task’s full destination", () => {
	const settings = { ...DEFAULT_NOTIFICATION_SETTINGS, smartAutoNudge: true, times: [] };
	const trends = analyzeStudyTrends([{ entries: Array.from({ length: 3 }, () => ({ time: "19:30" })) }]);
	const tasks = [{ id: "listen", title: "Listen", href: "/listen?count=5" }];
	const schedule = buildDailyNudges({ settings, trends, tasks });
	assert.deepEqual(
		schedule.map((nudge) => nudge.href),
		["/listen?count=5"],
	);
});

test("the schedule endpoint scopes history, totals and plans to the device and refreshes after practice", async () => {
	const root = mkdtempSync(path.join(tmpdir(), "lanna-reminders-"));
	const restore = patchEnv({ LANNA_DATA_DIR: root, LANNA_PROFILE: "slovak" });
	try {
		const { GET } = await import("../app/api/reminders/schedule/route.ts");
		const { writeSettings } = await import("../src/store/settings.ts");
		const { setGoal, recordActiveTime } = await import("../src/server/lesson.ts");
		const { subscribe } = await import("../src/core/events.ts");
		const fetchPlan = async (params = "") => {
			const response = await GET(new Request(`http://localhost/api/reminders/schedule?tz=0${params}`));
			assert.equal(response.status, 200);
			return response.json();
		};
		writeSettings({ version: 1, notifications: readNotificationSettings({ times: ["08:30"] }) });
		assert.deepEqual((await fetchPlan()).schedule, []);
		setGoal({ minutesPerDay: 5, onboarded: true }, 0);
		const visible = await fetchPlan();
		assert.deepEqual(
			visible.schedule.map((item: { time: string }) => item.time),
			["08:30"],
		);
		assert.equal(visible.schedule[0].languageId, "slovak");
		const hidden = await fetchPlan("&hidden=slovak");
		assert.deepEqual(hidden.languages, []);
		assert.deepEqual(hidden.schedule, []);
		assert.equal(hidden.dailyGoal, 0);
		assert.equal(hidden.todayMinutes, 0);
		assert.equal(hidden.trends.totalSessions, 0);
		assert.doesNotMatch(JSON.stringify(hidden), /slovak|slovenčina/i);
		let changed = false;
		const off = subscribe((event) => {
			if (event.type === "reminders-changed") changed = true;
		});
		try {
			recordActiveTime("review", 300_000, 0);
		} finally {
			off();
		}
		assert.ok(changed);
		assert.deepEqual((await fetchPlan()).schedule, []);
	} finally {
		restore();
		rmSync(root, { recursive: true, force: true });
	}
});
