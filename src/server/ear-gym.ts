/**
 * Ear Gym round (2026-11-29) behind /phonology and /api/ear-gym. The page
 * shows ten minimal-pair trials built from the seed it was rendered with
 * (src/core/phonology.ts earGymRound). The server rebuilds the same trials,
 * so the target word and its example sentence come from the dataset, never
 * from the client. A finished round earns XP, adds the day's listening
 * minutes and logs one rep per pair, so the day log and My mistakes see it.
 */

import {
	earGymRound,
	earGymXp,
	getPhonologyData,
	getPhonologyPairs,
	type EarGymExercise,
	type PhonologyPair,
} from "../core/phonology.ts";
import { addMinutes, sessionMs } from "../core/active-time.ts";
import { dayKey } from "../core/review.ts";
import { appendLessonLog, type LessonLogRep } from "../store/corpus.ts";
import { progressStore } from "../store/progress.ts";

export interface EarGymTrial {
	trial: EarGymExercise;
	/** The pair the trial came from; its example sentence goes in the log. */
	pair: PhonologyPair;
}

/** The round the page showed, rebuilt from its seed. Null when the language has no pairs for that sound. */
export function earGymTrials(languageId: string, family: string, seed: number, round: number): EarGymTrial[] | null {
	const dataset = getPhonologyData(languageId);
	if (!dataset) return null;
	if (family !== "all" && !dataset.families.some((f) => f.id === family)) return null;
	const pool = getPhonologyPairs(languageId, family === "all" ? {} : { family });
	if (pool.length === 0) return null;
	const pairs = new Map(pool.map((p) => [p.id, p]));
	return earGymRound(pool, seed + round).map((trial) => ({ trial, pair: pairs.get(trial.pairId)! }));
}

export interface EarGymRecord {
	trials: EarGymTrial[];
	/** The word picked for each pair, null for "I can't tell". */
	answers: Array<string | null>;
	activeMs?: number;
	tz?: number;
}

export interface EarGymOutcome {
	xp: number;
	correct: number;
	total: number;
}

export function recordEarGym(input: EarGymRecord, now = new Date()): EarGymOutcome {
	const reps = input.trials.map(({ trial, pair }, i): LessonLogRep => {
		const given = input.answers[i] ?? null;
		return {
			itemId: trial.pairId,
			kind: "pair",
			unit: "ear-gym",
			slug: "",
			lemma: trial.targetWord,
			gloss: trial.targetMeaning,
			sentence: (trial.targetMember === "a" ? pair.exampleA : pair.exampleB) || trial.targetWord,
			translation: trial.targetMeaning,
			answer: trial.targetWord,
			given: given ?? "",
			verdict: given === trial.targetWord ? "exact" : "wrong",
			assisted: false,
			options: trial.options.map((o) => o.word),
		};
	});
	const total = reps.length;
	const correct = reps.filter((r) => r.verdict === "exact").length;
	const xp = earGymXp(correct, total);
	const ms = sessionMs(input);
	const key = dayKey(now, input.tz);
	const p = progressStore.read();
	const day = (p.days[key] ??= { xp: 0, lessons: 0, reps: 0, reviews: 0 });
	day.reps += total;
	day.xp += xp;
	addMinutes(day, "ear-gym", ms);
	p.xp += xp;
	progressStore.write(p);
	try {
		appendLessonLog({
			id: `ear-gym_${now.getTime().toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
			at: now.toISOString(),
			day: key,
			unit: "ear-gym",
			mode: "ear-gym",
			ms,
			xp,
			correct,
			total,
			perfect: total > 0 && correct === total,
			queued: [],
			reps,
		});
	} catch (err) {
		console.warn("[ear-gym] could not append the lesson log:", err instanceof Error ? err.message : err);
	}
	return { xp, correct, total };
}
