import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { runInNewContext } from "node:vm";
import {
	alarmMatchesMoment,
	alarmSlotKey,
	compareAlarmCandidates,
	findDueAlarm,
	formatAlarmCountdown,
	formatAlarmDays,
	nextAlarmOccurrence,
	sanitizeAlarmSettings,
	sanitizeUserSettings,
	sentenceWordCount,
	type AlarmCandidateMeta,
	type WakeAlarm,
} from "../src/core/index.ts";
import { parseAlarmSettingsBody } from "../src/server/settings-body.ts";

const require = createRequire(import.meta.url);
const { registerAlarmIPC } = require("../electron/alarm-ipc.cjs");

function sampleAlarm(overrides: Partial<WakeAlarm> = {}): WakeAlarm {
	return {
		id: "morning-1",
		time: "07:00",
		enabled: true,
		days: [],
		label: "Morning Slovak",
		requiredCorrect: 5,
		tone: "bright",
		gradualRamp: true,
		...overrides,
	};
}

describe("wake-up alarm core schedule", () => {
	it("matches exact clock minute and respects weekday filters and enabled state", () => {
		const mondayMorning = new Date(2026, 10, 9, 7, 0, 12); // Mon Nov 9 2026 07:00
		const sundayMorning = new Date(2026, 10, 8, 7, 0, 0); // Sun Nov 8 2026 07:00
		const everyday = sampleAlarm({ days: [] });
		const weekdaysOnly = sampleAlarm({ days: [1, 2, 3, 4, 5] });
		const disabled = sampleAlarm({ enabled: false });

		assert.equal(alarmMatchesMoment(everyday, mondayMorning), true);
		assert.equal(alarmMatchesMoment(everyday, sundayMorning), true);
		assert.equal(alarmMatchesMoment(weekdaysOnly, mondayMorning), true);
		assert.equal(alarmMatchesMoment(weekdaysOnly, sundayMorning), false);
		assert.equal(alarmMatchesMoment(disabled, mondayMorning), false);
	});

	it("fires once per scheduled slot and skips already-fired slots", () => {
		const now = new Date(2026, 10, 9, 7, 0, 5);
		const alarm = sampleAlarm();
		const due = findDueAlarm([alarm], [], now);
		assert.equal(due?.id, "morning-1");

		const slot = alarmSlotKey(alarm, now);
		assert.equal(findDueAlarm([alarm], [slot], now), null);
	});

	it("computes the earliest next occurrence across midnight and specific weekdays", () => {
		const fridayEvening = new Date(2026, 10, 6, 22, 30, 0); // Fri Nov 6 2026 22:30
		const weekdayAlarm = sampleAlarm({ id: "wk", time: "07:00", days: [1, 2, 3, 4, 5] });
		const weekendAlarm = sampleAlarm({ id: "we", time: "08:30", days: [0, 6] });

		const next = nextAlarmOccurrence([weekdayAlarm, weekendAlarm], fridayEvening);
		assert.ok(next);
		assert.equal(next.alarm.id, "we");
		assert.equal(next.at.getDay(), 6);
		assert.equal(next.at.getHours(), 8);
		assert.equal(next.at.getMinutes(), 30);
		assert.equal(next.minutesUntil, 600);
		assert.equal(formatAlarmCountdown(next.minutesUntil), "in 10 h");
	});

	it("formats weekday labels cleanly", () => {
		assert.equal(formatAlarmDays([]), "Every day");
		assert.equal(formatAlarmDays([1, 2, 3, 4, 5]), "Weekdays");
		assert.equal(formatAlarmDays([0, 6]), "Weekends");
		assert.equal(formatAlarmDays([0, 3, 1]), "Mon, Wed, Sun");
	});

	it("ranks high-frequency everyday sentences first, then missed/hard words, then remaining cards", () => {
		const candidates: Array<{ id: string; meta: AlarmCandidateMeta }> = [
			{
				id: "rare-unmissed",
				meta: { rank: 3500, curated: false, wordCount: 6, lapses: 0, hardWord: false, dueIndex: 0 },
			},
			{
				id: "rare-leech",
				meta: { rank: 2400, curated: false, wordCount: 7, lapses: 4, hardWord: true, dueIndex: 1 },
			},
			{
				id: "rare-lapsed",
				meta: { rank: 1900, curated: false, wordCount: 5, lapses: 1, hardWord: false, dueIndex: 2 },
			},
			{
				id: "freq-tatoeba-long",
				meta: { rank: 120, curated: false, wordCount: 14, lapses: 0, hardWord: false, dueIndex: 3 },
			},
			{
				id: "freq-curated-natural",
				meta: { rank: 180, curated: true, wordCount: 6, lapses: 0, hardWord: false, dueIndex: 4 },
			},
			{
				id: "freq-curated-top",
				meta: { rank: 40, curated: true, wordCount: 5, lapses: 0, hardWord: false, dueIndex: 5 },
			},
		];

		const ordered = [...candidates]
			.sort((left, right) => compareAlarmCandidates(left.meta, right.meta))
			.map((entry) => entry.id);

		assert.deepEqual(ordered, [
			"freq-curated-top",
			"freq-curated-natural",
			"freq-tatoeba-long",
			"rare-leech",
			"rare-lapsed",
			"rare-unmissed",
		]);
		assert.equal(sentenceWordCount("Na námestí je veľa ľudí."), 5);
	});
});

describe("wake-up alarm settings sanitization and PUT parsing", () => {
	it("clamps out-of-range settings and drops malformed alarms on read", () => {
		const sanitized = sanitizeUserSettings({
			version: 1,
			alarm: {
				alarms: [
					{
						id: "a1",
						time: "6:30",
						enabled: true,
						days: [5, 1, 1, 9],
						requiredCorrect: 99,
						tone: "pulse",
						gradualRamp: false,
					},
					{ id: "bad", time: "25:99", enabled: true, days: [], requiredCorrect: 5, tone: "bright", gradualRamp: true },
				],
				emergencyHoldSeconds: 2,
				idleReRingSeconds: 200,
			},
		});

		assert.ok(sanitized?.alarm);
		assert.equal(sanitized.alarm.alarms.length, 1);
		assert.equal(sanitized.alarm.alarms[0]!.time, "06:30");
		assert.deepEqual(sanitized.alarm.alarms[0]!.days, [1, 5]);
		assert.equal(sanitized.alarm.alarms[0]!.requiredCorrect, 15);
		assert.equal(sanitized.alarm.emergencyHoldSeconds, 5);
		assert.equal(sanitized.alarm.idleReRingSeconds, 60);
	});

	it("validates PUT /api/settings/alarm bodies strictly", () => {
		const valid = parseAlarmSettingsBody({
			alarms: [sampleAlarm({ time: "7:15", days: [1, 3, 5] })],
			emergencyHoldSeconds: 10,
			idleReRingSeconds: 25,
		});
		assert.equal(valid.ok, true);
		if (valid.ok) {
			assert.equal(valid.settings.alarms[0]!.time, "07:15");
		}

		assert.equal(parseAlarmSettingsBody(null).ok, false);
		assert.equal(parseAlarmSettingsBody({ alarms: "nope" }).ok, false);
		assert.equal(
			parseAlarmSettingsBody({
				alarms: [sampleAlarm({ time: "99:99" })],
			}).ok,
			false,
		);
		assert.equal(
			parseAlarmSettingsBody({
				alarms: [sampleAlarm({ requiredCorrect: 1 })],
			}).ok,
			false,
		);
		assert.equal(
			parseAlarmSettingsBody({
				alarms: [sampleAlarm({ id: "dup" }), sampleAlarm({ id: "dup", time: "08:00" })],
			}).ok,
			false,
		);
		assert.equal(
			parseAlarmSettingsBody({
				alarms: [],
				emergencyHoldSeconds: 2,
			}).ok,
			false,
		);
	});

	it("returns safe defaults for missing alarm settings", () => {
		const empty = sanitizeAlarmSettings(undefined);
		assert.deepEqual(empty.alarms, []);
		assert.equal(empty.emergencyHoldSeconds, 10);
		assert.equal(empty.idleReRingSeconds, 25);
	});
});

describe("wake-up alarm server drill and grading", () => {
	it("builds real retrieval items from review and blitz pools and records answers", async () => {
		const scratch = mkdtempSync(path.join(tmpdir(), "lanna-alarm-test-"));
		const previousDir = process.env.LANNA_DATA_DIR;
		process.env.LANNA_DATA_DIR = scratch;
		try {
			const { alarmDrillFor, answerAlarmDrillItem, completeAlarmDrill } = await import("../src/server/alarm.ts");
			const { setGoal } = await import("../src/server/lesson.ts");
			assert.deepEqual(alarmDrillFor({ count: 5 }).items, []);
			setGoal({ minutesPerDay: 20, onboarded: true });
			const { GET } = await import("../app/api/alarm/drill/route.ts");
			const response = await GET(new Request("http://localhost/api/alarm/drill?count=5&hidden=slovak"));
			assert.equal(response.status, 200);
			const hidden = await response.json();
			assert.deepEqual(hidden.items, []);
			assert.deepEqual(hidden.languages, {});
			assert.equal(hidden.reviewCount + hidden.blitzCount, 0);
			assert.doesNotMatch(JSON.stringify(hidden), /slovak|slovenčina/i);
			const payload = alarmDrillFor({ count: 5, tz: 0 });
			assert.ok(payload.items.length >= 5, `expected at least 5 drill items, got ${payload.items.length}`);
			assert.equal(payload.languageId, "slovak");
			assert.equal(payload.items[0]!.languageId, "slovak");
			assert.ok(payload.languages.slovak);
			assert.ok(payload.items.every((item) => Boolean(payload.languages[item.languageId])));

			const first = payload.items[0]!;
			const wrongOutcome = answerAlarmDrillItem({
				source: first.source,
				cardId: first.cardId,
				expected: first.answer,
				alternatives: first.alternatives,
				given: "zzzzzz",
				spans: first.spans,
				ms: 1500,
				activeMs: 1500,
				tz: 0,
			});
			assert.equal(wrongOutcome.accepted, false);
			assert.equal(wrongOutcome.verdict, "wrong");

			const second = payload.items[1] ?? first;
			const rightOutcome = answerAlarmDrillItem({
				source: second.source,
				cardId: second.cardId,
				expected: second.answer,
				alternatives: second.alternatives,
				given: second.answer,
				spans: second.spans,
				ms: 2000,
				activeMs: 2000,
				tz: 0,
			});
			assert.equal(rightOutcome.accepted, true);
			assert.equal(rightOutcome.verdict, "exact");

			const { enqueueWords } = await import("../src/server/review.ts");
			const enqueued = enqueueWords(payload.items.slice(2).map((item) => item.slug));
			assert.ok(enqueued.length > 0, "expected a word to enter review");
			const reviewItem = alarmDrillFor({ count: 8, tz: 0 }).items.find(
				(item) => item.source === "review" && enqueued.includes(item.slug),
			);
			assert.ok(reviewItem, "expected a review item in the drill");
			const helpedOutcome = answerAlarmDrillItem({
				source: "review",
				cardId: reviewItem.cardId,
				given: reviewItem.answer,
				spans: reviewItem.spans,
				ms: 1500,
				tz: 0,
				hints: 2,
			});
			assert.equal(helpedOutcome.verdict, "exact");
			assert.equal(helpedOutcome.rating, 2, "a base-form hint caps the review rating at Hard");

			const missedReview = answerAlarmDrillItem({
				source: "review",
				cardId: reviewItem.cardId,
				given: "zzzzzz",
				spans: reviewItem.spans,
				tz: 0,
			});
			assert.equal(missedReview.verdict, "wrong");
			assert.equal(missedReview.reason?.answer, reviewItem.answer, "a missed review item explains what was needed");

			const blitzItem = payload.items.find((item) => item.source === "blitz");
			assert.ok(blitzItem, "expected a blitz item in the drill");
			const blitzTarget = {
				slug: blitzItem.slug,
				lemma: blitzItem.lemma,
				gloss: blitzItem.gloss,
				sentence: blitzItem.sentence,
				at: blitzItem.pieces[0]!.length,
			};
			const missedBlitz = answerAlarmDrillItem({
				source: "blitz",
				expected: blitzItem.answer,
				given: "zzzzzz",
				target: blitzTarget,
				tz: 0,
			});
			assert.equal(missedBlitz.reason?.answer, blitzItem.answer, "a missed blitz item explains what was needed");
			assert.equal(missedBlitz.reason?.given, "zzzzzz");
			assert.equal(
				answerAlarmDrillItem({
					source: "blitz",
					expected: blitzItem.answer,
					given: "zzzzzz",
					target: { ...blitzTarget, at: blitzTarget.at + 1 },
					tz: 0,
				}).reason,
				undefined,
				"a target that does not point at the answer gives no explanation",
			);
			const completion = completeAlarmDrill({
				languageId: payload.languageId,
				blitzReps: [
					{
						itemId: blitzItem.id,
						slug: blitzItem.slug,
						unit: blitzItem.unit,
						verdict: "exact",
						given: blitzItem.answer,
						answer: blitzItem.answer,
						sentence: blitzItem.sentence,
						translation: blitzItem.translation,
						lemma: blitzItem.lemma,
						gloss: blitzItem.gloss,
						latencyMs: 2100,
					},
				],
				ms: 5000,
				activeMs: 4000,
				tz: 0,
				clientId: "alarm-test-1",
			});
			assert.equal(completion.recordedBlitzReps, 1);
		} finally {
			if (previousDir === undefined) delete process.env.LANNA_DATA_DIR;
			else process.env.LANNA_DATA_DIR = previousDir;
			rmSync(scratch, { recursive: true, force: true });
		}
	});
});

describe("desktop alarm IPC and preload bridge", () => {
	it("raises window, flashes frame, bounces dock, and manages powerSaveBlocker for trusted senders only", async () => {
		const handlers = new Map<string, (event: unknown, payload?: unknown) => unknown>();
		const actions: string[] = [];
		const blockers = new Map<number, string>();
		let nextBlockerId = 1;
		let trusted = true;

		class FakeNotification {
			static isSupported() {
				return true;
			}
			constructor(public options: Record<string, unknown>) {}
			on() {
				return this;
			}
			show() {
				actions.push(`notify:${String(this.options.title)}`);
			}
		}

		const win = {
			isMinimized: () => true,
			restore: () => actions.push("restore"),
			show: () => actions.push("show"),
			focus: () => actions.push("focus"),
			flashFrame: (flag: boolean) => actions.push(`flash:${flag}`),
		};

		const alarmIPC = registerAlarmIPC(
			{
				handle: (channel: string, handler: (event: unknown, payload?: unknown) => unknown) =>
					handlers.set(channel, handler),
			},
			{
				trusted: () => trusted,
				BrowserWindow: { fromWebContents: () => win },
				Notification: FakeNotification,
				powerSaveBlocker: {
					start: (mode: string) => {
						const id = nextBlockerId++;
						blockers.set(id, mode);
						actions.push(`awake:${mode}`);
						return id;
					},
					isStarted: (id: number) => blockers.has(id),
					stop: (id: number) => {
						blockers.delete(id);
						actions.push(`awake:stop:${id}`);
					},
				},
				app: { dock: { bounce: (kind: string) => actions.push(`bounce:${kind}`) } },
			},
		);

		assert.equal(await handlers.get("lanna:alarm:ring")!({ sender: {} }, { title: "Wake up", body: "5 reps" }), true);
		assert.deepEqual(actions, ["restore", "show", "focus", "flash:true", "bounce:critical", "notify:Wake up"]);

		await handlers.get("lanna:alarm:stop")!({ sender: {} });
		assert.equal(actions.at(-1), "flash:false");

		assert.equal(await handlers.get("lanna:alarm:keep-awake")!({ sender: {} }, "app"), true);
		assert.equal(await handlers.get("lanna:alarm:keep-awake")!({ sender: {} }, "display"), true);
		assert.equal(await handlers.get("lanna:alarm:keep-awake")!({ sender: {} }, "off"), false);
		assert.equal(blockers.size, 0);

		trusted = false;
		assert.throws(() => handlers.get("lanna:alarm:ring")!({ sender: {} }, {}), /Untrusted desktop request/);
		alarmIPC.releaseAwakeBlocker();
	});

	it("exposes window.lanna.alarm channels in preload", async () => {
		let bridge!: {
			alarm: {
				ring: (payload: { title: string; body: string }) => Promise<boolean>;
				stop: () => Promise<boolean>;
				keepAwake: (mode: string) => Promise<boolean>;
			};
		};
		const invoked: string[] = [];
		runInNewContext(readFileSync(new URL("../electron/preload.cjs", import.meta.url), "utf8"), {
			process: { platform: "win32" },
			require: () => ({
				contextBridge: {
					exposeInMainWorld: (_: string, value: typeof bridge) => {
						bridge = value;
					},
				},
				ipcRenderer: {
					on: () => {},
					invoke: async (channel: string) => {
						invoked.push(channel);
						return true;
					},
					removeListener: () => {},
				},
			}),
		});

		await bridge.alarm.ring({ title: "Wake", body: "Drill" });
		await bridge.alarm.keepAwake("display");
		await bridge.alarm.stop();
		assert.deepEqual(invoked, ["lanna:alarm:ring", "lanna:alarm:keep-awake", "lanna:alarm:stop"]);
	});
});
