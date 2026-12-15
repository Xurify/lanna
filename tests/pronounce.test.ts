import assert from "node:assert/strict";
import { test } from "node:test";
import {
	isPronScore,
	matchScore,
	parseAzure,
	passMade,
	PRON_CLEAR,
	pronLabel,
	pronReport,
	type PronScore,
} from "../src/core/pronounce.ts";
import { SPEAK_CLEAR_XP, speakCounts, speakXp } from "../src/core/speak.ts";

test("matchScore: intelligibility from a transcript — each expected word heard scores, each missing one is an omission", () => {
	const s = matchScore("Dobrý deň, ako sa máte?", "dobrý deň ako sa máte");
	assert.equal(s.engine, "match");
	assert.equal(s.overall, 100);
	assert.ok(s.words.every((w) => w.score === 100));
	const half = matchScore("Mám novú prácu.", "mám prácu");
	assert.equal(half.accuracy, 67);
	assert.deepEqual(
		half.words.find((w) => w.word === "novú"),
		{ word: "novú", score: 0, error: "omission" },
	);
	assert.equal(half.heard, "mám prácu");
	assert.ok(isPronScore(half));
	assert.ok(!isPronScore({ engine: "azure", words: "no" }));
});

test("parseAzure reads the detailed result: the four scores, words with error types, phonemes", () => {
	const score = parseAzure({
		RecognitionStatus: "Success",
		DisplayText: "Mám novú prácu.",
		NBest: [
			{
				Display: "Mám novú prácu.",
				PronunciationAssessment: {
					AccuracyScore: 78,
					FluencyScore: 90,
					CompletenessScore: 100,
					ProsodyScore: 70.4,
					PronScore: 80.2,
				},
				Words: [
					{
						Word: "Mám",
						PronunciationAssessment: { AccuracyScore: 95, ErrorType: "None" },
						Phonemes: [
							{ Phoneme: "m", PronunciationAssessment: { AccuracyScore: 99 } },
							{ Phoneme: "aa", PronunciationAssessment: { AccuracyScore: 92 } },
						],
					},
					{
						Word: "novú",
						PronunciationAssessment: { AccuracyScore: 40, ErrorType: "Mispronunciation" },
						Phonemes: [
							{ Phoneme: "n", PronunciationAssessment: { AccuracyScore: 80 } },
							{ Phoneme: "uu", PronunciationAssessment: { AccuracyScore: 20 } },
						],
					},
					{ Word: "prácu", PronunciationAssessment: { AccuracyScore: 0, ErrorType: "Omission" } },
				],
			},
		],
	});
	assert.ok(score);
	assert.equal(score.engine, "azure");
	assert.equal(score.accuracy, 78);
	assert.equal(score.overall, 80);
	assert.equal(score.fluency, 90);
	assert.equal(score.prosody, 70);
	assert.equal(score.words[1]!.error, "mispronunciation");
	assert.equal(score.words[1]!.phonemes![1]!.p, "uu");
	assert.equal(score.words[2]!.error, "omission");
	assert.equal(score.words[2]!.score, 0);
	assert.equal(parseAzure({ RecognitionStatus: "NoMatch" }), null);
	assert.equal(parseAzure({}), null);
});

test("a fast pass counts only in the window AND clear; labels; the Speak XP for clear lines", () => {
	assert.equal(passMade(true, null), true, "no score: time alone decides");
	assert.equal(passMade(true, { overall: PRON_CLEAR }), true);
	assert.equal(passMade(true, { overall: PRON_CLEAR - 1 }), false, "fast but not clear does not count");
	assert.equal(passMade(false, { overall: 100 }), false);
	assert.equal(pronLabel(90), "Clear");
	assert.equal(pronLabel(72), "Mostly clear");
	assert.equal(pronLabel(55), "Rough");
	assert.equal(pronLabel(10), "Hard to follow");
	assert.equal(speakXp(4, 1, 2) - speakXp(4, 1), 2 * SPEAK_CLEAR_XP);
	const clear: PronScore = { engine: "azure", accuracy: 90, overall: 90, words: [] };
	const rough: PronScore = { engine: "azure", accuracy: 50, overall: 50, words: [] };
	const counts = speakCounts([
		{ role: "tutor", text: "Dobrý deň.", at: "" },
		{ role: "learner", text: "Dobrý deň.", at: "", pron: clear },
		{ role: "tutor", text: "Čo si dáte?", at: "" },
		{ role: "learner", text: "Kávu, prosím.", at: "", pron: rough },
		{ role: "tutor", text: "Hneď.", at: "" },
		{ role: "learner", text: "Ďakujem.", at: "", via: "typed" },
	]);
	assert.equal(counts.learner, 3);
	assert.equal(counts.spoken, 2);
	assert.equal(counts.clear, 1);
});

test("the report: sounds heard at least twice that stay low, words that keep coming out wrong, worst first", () => {
	const line = (words: Array<[string, number, Array<[string, number]>]>, overall = 80): PronScore => ({
		engine: "azure",
		accuracy: overall,
		overall,
		words: words.map(([word, score, ph]) => ({
			word,
			score,
			...(score < 60 ? { error: "mispronunciation" as const } : {}),
			phonemes: ph.map(([p, s]) => ({ p, score: s })),
		})),
	});
	const report = pronReport([
		line(
			[
				[
					"žena",
					40,
					[
						["zh", 30],
						["e", 90],
						["n", 95],
						["a", 92],
					],
				],
				[
					"chlieb",
					50,
					[
						["x", 35],
						["l", 90],
						["ie", 88],
						["b", 90],
					],
				],
			],
			60,
		),
		line(
			[
				[
					"život",
					45,
					[
						["zh", 25],
						["i", 90],
						["v", 90],
						["o", 90],
						["t", 90],
					],
				],
				[
					"dom",
					95,
					[
						["d", 95],
						["o", 95],
						["m", 95],
					],
				],
			],
			85,
		),
		line(
			[
				[
					"ryba",
					92,
					[
						["r", 60],
						["i", 90],
						["b", 95],
						["a", 95],
					],
				],
			],
			95,
		),
	]);
	assert.equal(report.lines, 3);
	assert.equal(report.average, 80);
	assert.equal(report.sounds[0]!.p, "zh", "the sound that stays low comes first");
	assert.deepEqual(report.sounds[0]!.in, ["žena", "život"]);
	assert.ok(!report.sounds.some((s) => s.p === "x"), "heard once only: not reported yet");
	assert.ok(!report.sounds.some((s) => s.p === "r"), "60 is not weak");
	assert.deepEqual(
		report.words.map((w) => w.word),
		["žena", "život", "chlieb"],
	);
	assert.equal(pronReport([]).average, null);
});
