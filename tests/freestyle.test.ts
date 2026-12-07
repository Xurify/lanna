import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";

const TMP_DATA = fs.mkdtempSync(path.join(os.tmpdir(), "lanna-freestyle-"));
process.env.LANNA_DATA_DIR = TMP_DATA;

after(() => {
	fs.rmSync(TMP_DATA, { recursive: true, force: true });
});

import {
	analyzeSpeechFlow,
	barDurationMs,
	bridgeOpenersFor,
	buildFreestyleDeck,
	computePassDelta,
	countSpokenWords,
	freestyleXp,
	matchFreestyleTargets,
	parseSpeechDebrief,
	recommendFreestyleStage,
	rhymeTailOf,
	spokenWordsPerMinute,
	type FlowSample,
	type FreestyleCandidate,
	type FreestyleLogEntry,
} from "../src/core/index.ts";

const { completeFreestyle, freestylePlan } = await import("../src/server/freestyle.ts");
const { fluencyStore } = await import("../src/store/speak.ts");
const { progressStore } = await import("../src/store/progress.ts");

test("speech-flow: merges tiny syllable dips and locates the longest hesitation pause", () => {
	const samples: FlowSample[] = [];
	for (let ms = 0; ms <= 10_000; ms += 100) {
		const tinyDip = ms >= 1500 && ms < 1700;
		const longStall = ms >= 4000 && ms < 6900;
		samples.push({ atMs: ms, active: !tinyDip && !longStall });
	}
	const summary = analyzeSpeechFlow(samples, 10_000);
	assert.equal(summary.pausesOver1s, 1);
	assert.equal(summary.stallsOver2500ms, 1);
	assert.equal(summary.longestPauseMs, 2900);
	assert.equal(summary.longestPauseAtMs, 4000);
	assert.ok(summary.talkingShare > 0.65 && summary.talkingShare < 0.75);
	assert.equal(summary.segments.length, 3);
});

test("speech-flow: counts words and wpm across Slovak, Russian, and Estonian scripts", () => {
	assert.equal(countSpokenWords("Ráno pijem čiernu kávu a idem do práce."), 8);
	assert.equal(countSpokenWords("Каждое утро я пью горячий кофе дома."), 7);
	assert.equal(countSpokenWords("Igal hommikul ma joon kohvi ja söön leiba."), 8);
	assert.equal(spokenWordsPerMinute("a b c d e f g h i j", 30_000), 20);

	const delta = computePassDelta(
		{ wpm: 68, talkingShare: 0.76, longestPauseMs: 3100, targetsHit: 4, targetsTotal: 6 },
		{ wpm: 89, talkingShare: 0.91, longestPauseMs: 1200, targetsHit: 6, targetsTotal: 6 },
	);
	assert.deepEqual(delta, {
		wpmDelta: 21,
		talkingShareDelta: 15,
		longestPauseDeltaMs: -1900,
		targetsDelta: 2,
	});
});

test("freestyle: rhyme tails and deck pairing work across Slovak, Russian, and Estonian", () => {
	assert.equal(rhymeTailOf("káva", "sk-SK"), "va");
	assert.equal(rhymeTailOf("hlava", "sk-SK"), "va");
	assert.equal(rhymeTailOf("вода", "ru-RU"), "да");
	assert.equal(rhymeTailOf("еда", "ru-RU"), "да");
	assert.equal(rhymeTailOf("kodu", "et-EE"), "du");
	assert.equal(rhymeTailOf("pidu", "et-EE"), "du");

	const russianCandidates: FreestyleCandidate[] = [
		{ slug: "voda", lemma: "вода", gloss: "water", forms: ["воду", "воды"], rank: 10, known: true, reviewCard: true },
		{ slug: "eda", lemma: "еда", gloss: "food", forms: ["еду", "еды"], rank: 20, known: true, reviewCard: true },
		{ slug: "dom", lemma: "дом", gloss: "house", forms: ["дома", "дому"], rank: 15, known: true, reviewCard: true },
		{ slug: "grom", lemma: "гром", gloss: "thunder", forms: ["грома"], rank: 50, known: true, reviewCard: false },
		{ slug: "kniga", lemma: "книга", gloss: "book", forms: ["книгу"], rank: 30, known: true, reviewCard: true },
		{ slug: "utro", lemma: "утро", gloss: "morning", forms: ["утром"], rank: 25, known: true, reviewCard: true },
	];

	const deck = buildFreestyleDeck(russianCandidates, { bars: 4, rhymePairs: true, tag: "ru-RU", seed: 42 });
	assert.equal(deck.length, 4);
	assert.ok(deck.some((bar) => bar.pairGroup !== null));
});

test("freestyle: matches inflected forms in Slovak, Russian, and Estonian transcripts", () => {
	const slovakTargets = [
		{ slug: "kava", lemma: "káva", gloss: "coffee", forms: ["kávu", "kávy"], pairGroup: 1, fromDeck: true },
		{
			slug: "kuchyna",
			lemma: "kuchyňa",
			gloss: "kitchen",
			forms: ["kuchyne", "kuchyni"],
			pairGroup: null,
			fromDeck: true,
		},
		{ slug: "praca", lemma: "práca", gloss: "work", forms: ["práce", "práci"], pairGroup: null, fromDeck: true },
	];
	const skMatch = matchFreestyleTargets("Ráno idem do kuchyne a pijem čiernu kávu.", slovakTargets, "sk-SK");
	assert.deepEqual(
		skMatch.hit.map((item) => item.slug),
		["kava", "kuchyna"],
	);
	assert.deepEqual(
		skMatch.missed.map((item) => item.slug),
		["praca"],
	);

	const russianTargets = [
		{ slug: "voda", lemma: "вода", gloss: "water", forms: ["воду", "воды"], pairGroup: null, fromDeck: true },
	];
	const ruMatch = matchFreestyleTargets("Утром я пью холодную воду.", russianTargets, "ru-RU");
	assert.equal(ruMatch.hit.length, 1);

	const estonianTargets = [
		{ slug: "kodu", lemma: "kodu", gloss: "home", forms: ["koju", "kodus"], pairGroup: null, fromDeck: true },
	];
	const etMatch = matchFreestyleTargets("Õhtul ma lähen koju.", estonianTargets, "et-EE");
	assert.equal(etMatch.hit.length, 1);
});

test("freestyle: stage progression, bar timing, openers, XP, and debrief parser", () => {
	assert.equal(barDurationMs(null, 1), null);
	assert.equal(barDurationMs(60, 1), 4000);
	assert.ok((barDurationMs(60, 2) ?? 9999) < 4000);
	assert.ok(bridgeOpenersFor("sk").length >= 4);
	assert.ok(bridgeOpenersFor("ru").length >= 4);
	assert.ok(bridgeOpenersFor("et").length >= 4);
	assert.equal(freestyleXp({ activeSec: 5, targetsHit: 2, targetsTotal: 4, pass: 1 }), 0);
	assert.ok(freestyleXp({ activeSec: 45, targetsHit: 6, targetsTotal: 6, pass: 1 }) > 15);

	const entry = (
		stage: FreestyleLogEntry["stage"],
		talkingShare: number,
		longestPauseMs: number,
	): FreestyleLogEntry => ({
		mode: "freestyle",
		at: new Date().toISOString(),
		day: "2026-11-30",
		stage,
		pass: 1,
		bpm: 60,
		rhymePairs: true,
		activeMs: 40_000,
		wpm: 72,
		talkingShare,
		longestPauseMs,
		targetsTotal: 6,
		targetsHit: 5,
		missedSlugs: [],
		xp: 20,
	});
	assert.equal(recommendFreestyleStage([entry("steady", 0.84, 2100)], "steady"), "steady");
	assert.equal(recommendFreestyleStage([entry("steady", 0.84, 2100), entry("steady", 0.86, 1800)], "steady"), "flow");
	assert.equal(recommendFreestyleStage([entry("steady", 0.84, 3400), entry("steady", 0.86, 1800)], "steady"), "steady");

	const debrief = parseSpeechDebrief(
		'```json\n{"repairs":[{"yours":"do kuchyňa","right":"do kuchyne","rule":"do takes genitive","lemma":"kuchyňa"},{"yours":"same","right":"same","rule":"noop"}],"rescue":{"word":"práca","text":"Idem do práce.","en":"I go to work."}}\n```',
	);
	assert.ok(debrief?.judged);
	assert.equal(debrief?.repairs.length, 1);
	assert.equal(debrief?.rescue?.word, "práca");
});

test("freestyle server: builds a plan and persists completed runs into fluency and progress stores", async () => {
	const plan = freestylePlan({ stage: "steady", rhymePairs: true, seed: 123 });
	assert.equal(plan.stage, "steady");
	assert.ok(plan.bars.length > 0);
	assert.ok(plan.openers.length > 0);

	const sampleTranscript = plan.bars
		.slice(0, 2)
		.map((bar) => bar.lemma)
		.join(" a potom ");

	const outcome = await completeFreestyle(
		{
			stage: "steady",
			pass: 1,
			bpm: 60,
			rhymePairs: true,
			activeSec: 45,
			talkingShare: 0.85,
			longestPauseMs: 1900,
			transcript: sampleTranscript,
			targets: plan.bars,
			tz: 0,
		},
		{ now: new Date("2026-11-30T12:00:00Z"), judge: false },
	);

	assert.ok(outcome.xp > 0);
	assert.ok(outcome.hitSlugs.length >= 2);
	assert.equal(outcome.debrief.judged, false);

	const logged = fluencyStore.list().filter((item) => item.mode === "freestyle");
	assert.equal(logged.length, 1);
	assert.equal(logged[0]!.stage, "steady");

	const progress = progressStore.read();
	assert.ok(progress.xp >= outcome.xp);
	assert.equal(progress.days["2026-11-30"]?.speaks, 1);
});
