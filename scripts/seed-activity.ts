/**
 * Demo learner activity for screenshots: lesson history with first-try misses
 * over the past nine days, and review cards that are due now, so Review,
 * Mistakes and Progress show real content instead of empty states.
 *
 *   LANNA_DATA_DIR=<seeded sandbox> bun scripts/seed-activity.ts
 *
 * `bun run sandbox:run -- --seed-activity -- ...` runs it after the base seed.
 * Refuses to run outside a sandbox data folder, so it never touches real days.
 */

import path from "node:path";
import { analyzeNow } from "../src/server/mistakes-snapshot.ts";
import { lessonFor, recordLesson, type RepResult } from "../src/server/lesson.ts";
import { reviewStatus } from "../src/server/review.ts";
import { reviewStore } from "../src/store/review.ts";
import type { LessonItem, UnitId } from "../src/core/lesson.ts";

const dir = process.env.LANNA_DATA_DIR;
if (!dir || !path.basename(dir).startsWith("lanna-sandbox-")) {
	console.error("Set LANNA_DATA_DIR to a lanna-sandbox-* folder (bun run sandbox:run -- --seed-activity makes one).");
	process.exit(1);
}

const DAY_MS = 86_400_000;
const now = Date.now();

/** A believable wrong first answer: another option, the dictionary form, or a wrong ending. */
function wrongAnswer(item: LessonItem): string {
	const other = item.options?.find((o) => o !== item.answer);
	if (other) return other;
	if (item.lemma && item.lemma !== item.answer) return item.lemma;
	return `${item.answer.slice(0, -1)}a`;
}

// [days ago, unit, misses]
const plan: Array<[number, UnitId, number]> = [
	[9, "words", 2],
	[8, "present", 3],
	[6, "acc-fem", 4],
	[5, "present", 2],
	[4, "loc", 4],
	[3, "acc-fem", 2],
	[2, "acc-people", 3],
	[1, "loc", 2],
];

let lessons = 0;
for (const [ago, unit, misses] of plan) {
	const at = new Date(now - ago * DAY_MS + 2 * 3_600_000);
	const items = lessonFor(unit, 1000 + ago).items;
	if (!items.length) continue;
	const every = Math.max(2, Math.floor(items.length / misses));
	const reps: RepResult[] = items.map((item, i) => {
		const wrong = i % every === 1;
		const given = wrong ? wrongAnswer(item) : item.answer;
		const verdict = wrong ? "wrong" : "exact";
		return {
			itemId: item.id,
			slug: item.slug,
			kind: item.kind,
			verdict,
			first: { given, verdict },
			latencyMs: 2500 + (i % 5) * 900,
			detail: {
				unit: item.unit,
				lemma: item.lemma,
				gloss: item.gloss,
				sentence: item.sentence,
				translation: item.translation,
				answer: item.answer,
				given,
				hint: item.hint,
				trigger: item.trigger,
				options: item.options,
				form: item.form,
			},
		};
	});
	recordLesson({ unit, mode: "lesson", reps, ms: 240_000, activeMs: 220_000 }, at);
	lessons += 1;
}

reviewStatus(new Date(now - 4 * DAY_MS), undefined, { mint: true });
const cards = reviewStore.readCards();
let due = 0;
for (const card of Object.values(cards)) {
	if (due >= 8) break;
	card.state = "review";
	card.reps = 2;
	card.lapses = due % 3 === 0 ? 1 : 0;
	card.lastReview = new Date(now - 3 * DAY_MS).toISOString();
	card.due = new Date(now - DAY_MS + due * 60_000).toISOString();
	due += 1;
}
reviewStore.writeCards(cards);
analyzeNow(new Date(now));

console.log(`activity: ${lessons} lessons, ${Object.keys(cards).length} review cards, ${due} due`);
