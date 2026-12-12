import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, describe, test } from "node:test";
import type { VideoRecord } from "../src/core/watch.ts";

const TMP_DATA = fs.mkdtempSync(path.join(os.tmpdir(), "lanna-target-ladder-"));
process.env.LANNA_DATA_DIR = TMP_DATA;
delete process.env.LANNA_PROFILE;

const {
	listeningSample,
	sampleScore,
	buildSpeakLadderView,
	buildWatchLadderView,
	matchSpeakSceneForDated,
	targetLadderMinutes,
} = await import("../src/core/target-ladder.ts");
const { videoStore } = await import("../src/store/videos.ts");
const { milestoneStore } = await import("../src/store/milestones.ts");
const { progressStore } = await import("../src/store/progress.ts");
const { targetLadderStore } = await import("../src/store/target-ladders.ts");
const { recordListeningBaseline, completeLadderRung, speakTargetLadder, upcomingSpeakTargetLadder, watchTargetLadder } =
	await import("../src/server/target-ladder.ts");
const { recordPrep } = await import("../src/server/watch-prep.ts");
const { recordSection } = await import("../src/server/watch-sections.ts");
const { recordWatch } = await import("../src/server/watch.ts");

after(() => fs.rmSync(TMP_DATA, { recursive: true, force: true }));

function makeVideo(id: string, coverage: number, durationSec = 660): VideoRecord {
	const unknown = coverage < 0.93;
	return {
		id,
		lang: "sk",
		url: `https://youtu.be/${id}`,
		title: "Krátke slovenské správy",
		channel: "RTVS",
		durationSec,
		source: { kind: "captions", trackLang: "sk", via: "test" },
		translatedBy: "model",
		level: "B1",
		createdAt: "2026-11-30T08:00:00Z",
		coverage,
		expected: coverage,
		wordCount: 100,
		unknownCount: unknown ? 15 : 3,
		preTeach: unknown
			? [
					{ lemma: "správa", gloss: "news", count: 4, at: 0, example: "Dnes máme nové správy.", slug: "sprava" },
					{ lemma: "vláda", gloss: "government", count: 3, at: 0, example: "Vláda dnes rokovala.", slug: "vlada" },
				]
			: [],
		segments: [
			{
				i: 0,
				start: 0,
				end: 4,
				sk: "Dnes máme nové správy.",
				en: "Today we have new news.",
				tokens: [
					{ text: "Dnes", word: true },
					{ text: " ", word: false },
					{ text: "máme", word: true },
					{ text: " ", word: false },
					{ text: "nové", word: true },
					{ text: " ", word: false },
					{
						text: "správy",
						word: true,
						lemma: "správa",
						slug: "sprava",
						gloss: "news",
						fresh: unknown,
					},
					{ text: ".", word: false },
				],
			},
		],
		questions: [{ q: "Čo je dnes nové?", options: ["Správy", "Počasie", "Šport"], answer: 0 }],
		usage: { model: "test:faux", steps: [] },
	};
}

describe("targetLadderMinutes and dated Speak mapping", () => {
	test("caps Watch and Speak rung durations to target length and daily goal", () => {
		const speakRungs = targetLadderMinutes({ kind: "speak", targetMinutes: 6, goalMinutes: 35 });
		assert.deepEqual(speakRungs, [4, 5, 5, 6, 6]);
		for (const minutes of speakRungs) assert.ok(minutes <= 6);

		const speakTinyGoal = targetLadderMinutes({ kind: "speak", targetMinutes: 6, goalMinutes: 5 });
		assert.deepEqual(speakTinyGoal, [4, 5, 5, 5, 5]);

		const elevenMinWatch = targetLadderMinutes({ kind: "watch", targetMinutes: 11, goalMinutes: 35 });
		assert.equal(elevenMinWatch[4], 11);

		const smallGoalWatch = targetLadderMinutes({ kind: "watch", targetMinutes: 20, goalMinutes: 8 });
		for (const minutes of smallGoalWatch) {
			assert.ok(minutes >= 3 && minutes <= 8);
		}
	});

	test("maps dated Speak descriptions to built-in scenes with safe fallback", () => {
		assert.equal(matchSpeakSceneForDated("Meet my wife's family in Bratislava", null), "family");
		assert.equal(matchSpeakSceneForDated("Order lunch at a traditional restaurant", null), "restaurant");
		assert.equal(matchSpeakSceneForDated("Explain symptoms to a doctor", null), "doctor");
		assert.equal(matchSpeakSceneForDated("Buy a train ticket at the station", null), "station");
		assert.equal(matchSpeakSceneForDated("Chat with an unknown neighbor", null), "cafe");
	});
});

describe("Watch and Speak target ladders on server", () => {
	test("Watch ladder triggers only under 93% coverage and hooks prep, sections, step, and flow", () => {
		progressStore.write({
			xp: 0,
			days: {},
			units: {},
			exams: {},
			recent: [],
			goal: { level: "B1", minutesPerDay: 30, onboardedAt: "2026-11-01T10:00:00Z" },
		});

		const easyVideo = makeVideo("easyvid0001", 0.96, 300);
		videoStore.put(easyVideo);
		assert.equal(watchTargetLadder(easyVideo.id), null);

		const hardVideo = makeVideo("hardvid0001", 0.85, 660);
		videoStore.put(hardVideo);
		const initial = watchTargetLadder(hardVideo.id);
		assert.ok(initial);
		assert.equal(initial.activeDay, 1);
		assert.equal(initial.baselineCoverage, 0.85);
		assert.equal(initial.rungs[4]?.minutes, 11);

		const key = listeningSample(hardVideo).key;
		assert.equal(sampleScore(hardVideo, { key, answers: [] }), null);
		assert.equal(sampleScore(hardVideo, { key: "different", answers: [true] }), null);
		assert.equal(completeLadderRung({ kind: "watch", targetId: hardVideo.id, day: 5 })?.activeDay, 1);
		const afterDayOne = recordListeningBaseline(hardVideo.id, { key, answers: [false] });
		assert.equal(afterDayOne?.activeDay, 2);
		assert.deepEqual(afterDayOne?.dayOneComprehension, { right: 0, total: 1 });
		assert.equal(recordListeningBaseline(hardVideo.id, { key, answers: [true] })?.dayOneComprehension?.right, 0);

		videoStore.putPrep({
			videoId: hardVideo.id,
			level: "B1",
			createdAt: "2026-11-30T12:00:00Z",
			model: "test:faux",
			about: "News segment",
			parts: [{ from: 0, to: 0, what: "Intro" }],
			keys: [
				{
					at: 0,
					token: 6,
					span: 1,
					text: "správy",
					why: "news",
					lemma: "správa",
					slug: "sprava",
					gloss: "news",
				},
			],
			summary: [],
			summaryKnown: 0.9,
			summaryExpected: 0.95,
			drafts: 1,
			linesShown: 1,
			usage: { model: "test:faux", steps: [] },
		});
		recordPrep({ videoId: hardVideo.id, results: [{ id: "unknown", verdict: "exact", assisted: false }] });
		assert.equal(watchTargetLadder(hardVideo.id)?.activeDay, 2);
		recordPrep(
			{ videoId: hardVideo.id, results: [{ id: hardVideo.id + ":0:6:key", verdict: "exact", assisted: false }] },
			new Date("2026-12-01T12:00:00Z"),
		);
		assert.equal(watchTargetLadder(hardVideo.id)?.activeDay, 3);

		videoStore.putSections({
			videoId: hardVideo.id,
			level: "B1",
			createdAt: "2026-12-02T12:00:00Z",
			model: "test:faux",
			sections: [
				{
					title: "Opening",
					from: 0,
					to: 0,
					why: "Key noun",
					focus: [{ at: 0, token: 6, word: "správy", lemma: "správa", slug: "sprava", gloss: "news" }],
				},
			],
			linesShown: 1,
			usage: { model: "test:faux", steps: [] },
		});
		recordSection(
			{
				videoId: hardVideo.id,
				section: 0,
				results: [{ id: hardVideo.id + ":0:6", verdict: "exact", assisted: false }],
			},
			new Date("2026-12-02T12:00:00Z"),
		);
		assert.equal(watchTargetLadder(hardVideo.id)?.activeDay, 4);

		recordWatch(
			{
				videoId: hardVideo.id,
				mode: "step",
				stats: [{ i: 0, words: 4, sec: 4, replays: 0, slow: false, revealed: false, got: "first" }],
				answers: [0],
				tapped: [],
			},
			new Date("2026-12-03T12:00:00Z"),
		);
		assert.equal(watchTargetLadder(hardVideo.id)?.activeDay, 5);

		recordWatch(
			{
				videoId: hardVideo.id,
				mode: "flow",
				sample: { key, answers: [true] },
				stats: [{ i: 0, words: 4, sec: 4, replays: 0, slow: false, revealed: false, got: "first" }],
				answers: [0],
				tapped: [],
			},
			new Date("2026-12-04T12:00:00Z"),
		);
		const completed = watchTargetLadder(hardVideo.id);
		assert.equal(completed?.allDone, true);
		assert.equal(completed?.dayFiveComprehension?.right, 1);
		assert.ok(targetLadderStore.get("watch", hardVideo.id)?.completedDays[5]);
	});

	test("Speak target ladder builds for upcoming dated scene and caps at 6 min", () => {
		const now = new Date("2026-11-30T12:00:00Z");
		milestoneStore.upsert({
			def: {
				id: "dated-family",
				title: "Talk with my partner's family at dinner",
				line: "Keep up with casual conversation at dinner.",
				icon: "users",
				genre: "conversation",
				coverage: 0.95,
				wpm: 120,
				support: "interactive",
			},
			text: "Talk with my partner's family at dinner",
			mapping: {
				title: "Talk with my partner's family at dinner",
				line: "Keep up with casual conversation at dinner.",
				genre: "conversation",
				coverage: 0.95,
				wpm: 120,
				support: "interactive",
			},
			model: "test:faux",
			usage: { model: "test:faux", steps: [] },
			createdAt: "2026-11-29T12:00:00Z",
			date: "2026-12-20",
		});
		const upcoming = upcomingSpeakTargetLadder(0, now);
		assert.ok(upcoming);
		assert.equal(upcoming.kind, "speak");
		assert.equal(upcoming.rungs[1]?.href, "/speak/tutor?scene=family&mode=script");
		assert.equal(upcoming.rungs[3]?.href, "/speak/tutor?scene=family");
		for (const rung of upcoming.rungs) {
			assert.ok(rung.minutes <= 6);
		}
		const dayOneDone = completeLadderRung(
			{ kind: "speak", targetId: "dated-family", day: 1, note: "4/4 phrases checked" },
			now,
		);
		assert.equal(dayOneDone?.activeDay, 2);
		const skipped = completeLadderRung({ kind: "speak", targetId: "dated-family", day: 2, skipped: true });
		assert.equal(skipped?.activeDay, 3);
		assert.equal(skipped?.rungs[1]?.status, "skipped");
		assert.equal(skipped?.rungs.filter((r) => r.status === "done").length, 1);
		assert.equal(speakTargetLadder("dated-family", 0, now)?.activeDay, 3);
		assert.ok(
			buildWatchLadderView({
				video: makeVideo("viewonly001", 0.8),
				currentCoverage: 0.88,
				remainingUnknownCount: 8,
				goalMinutes: 30,
			}).baselineCoverage === 0.8,
		);
		assert.equal(
			buildSpeakLadderView({
				milestone: { id: "m1", title: "Order coffee at a cafe", date: "2026-12-15" },
				goalMinutes: 30,
			}).rungs[0]?.minutes,
			4,
		);
	});
});
