/**
 * Mix-ups service (src/core/mixups.ts): reads lesson and review answers
 * into the `mixups` record in progress.json, builds the Mix-ups lesson
 * (/lesson?mode=mixups) and puts an open mix-up's rule on the regular
 * lesson reps of its words.
 */

import { activeProfile } from "../../config.ts";
import { loadLexicon, type Lexicon } from "../agent/lexicon.ts";
import { processWide } from "../core/process-wide.ts";
import type { LessonPlan, RepVerdict } from "../core/lesson.ts";
import {
	buildMixupLesson,
	isReviewRetry,
	mixupEventOf,
	mixupFamiliesFor,
	mixupLexicon,
	mixupRule,
	openMixupFor,
	tallyMixups,
	type MixupEvent,
} from "../core/mixups.ts";
import type { ReviewCard } from "../core/review.ts";
import { progressStore, type ProgressRecord } from "../store/progress.ts";
import { aspectFrames } from "./aspect-frames.ts";

const mixupLexiconCache = processWide("server.mixups.lexicon", () => ({
	lexicon: null as Lexicon | null,
	frames: null as ReturnType<typeof aspectFrames> | null,
	families: null as ReturnType<typeof mixupFamiliesFor> | null,
	value: null as ReturnType<typeof mixupLexicon> | null,
}));

function getMixupLexicon(): ReturnType<typeof mixupLexicon> | null {
	const lexicon = loadLexicon();
	if (!lexicon || lexicon.entries.length === 0) return null;
	const frames = aspectFrames();
	const families = mixupFamiliesFor(activeProfile());
	const cache = mixupLexiconCache;
	if (cache.lexicon === lexicon && cache.frames === frames && cache.families === families && cache.value) {
		return cache.value;
	}
	const value = mixupLexicon(lexicon.entries, frames, families);
	mixupLexiconCache.lexicon = lexicon;
	mixupLexiconCache.frames = frames;
	mixupLexiconCache.families = families;
	mixupLexiconCache.value = value;
	return value;
}

function entries() {
	return loadLexicon()?.entries ?? [];
}

/** A lesson rep as the mix-up rules read it, or null when it does not count. */
export function lessonMixupEvent(
	rep: {
		slug: string;
		kind: string;
		first?: { given: string; verdict: RepVerdict; peeked?: boolean };
		detail?: { answer?: string; sentence?: string; again?: boolean; unit?: string; task?: string };
	},
	at: string,
): MixupEvent | null {
	const d = rep.detail;
	if (!d?.answer || d.task || !rep.first || !mixupEventOf({ kind: rep.kind, again: d.again, first: rep.first }))
		return null;
	// A Dvojičky pick shows both words: a miss on it counts even where the family cannot drill the pair yet.
	const visible = d.unit?.startsWith("pairs-") === true;
	return {
		slug: rep.slug,
		answer: d.answer,
		given: rep.first.given,
		verdict: rep.first.verdict,
		sentence: d.sentence ?? "",
		at,
		...(visible ? { visible: true } : {}),
	};
}

/** Count events into a progress record in place (the caller writes it). */
export function noteMixups(p: ProgressRecord, events: readonly MixupEvent[]): string[] {
	if (events.length === 0) return [];
	const lexicon = getMixupLexicon();
	if (!lexicon) return [];
	const { record, found } = tallyMixups(p.mixups ?? {}, events, lexicon);
	p.mixups = record;
	return found;
}

export function noteReviewMixup(
	card: ReviewCard,
	given: string,
	verdict: RepVerdict,
	hints: number | undefined,
	now: Date,
): void {
	if (hints || isReviewRetry(card)) return;
	try {
		const lexicon = getMixupLexicon();
		if (!lexicon) return;
		const snapshot = progressStore.readSnapshot().record;
		const existingMixups = snapshot.mixups ?? {};
		const before = JSON.stringify(existingMixups);
		const { record } = tallyMixups(
			structuredClone(existingMixups),
			[{ slug: card.slug, answer: card.answer, given, verdict, sentence: card.sentence, at: now.toISOString() }],
			lexicon,
		);
		if (JSON.stringify(record) !== before) {
			const progress = progressStore.read();
			progress.mixups = record;
			progressStore.write(progress);
		}
	} catch (error) {
		console.warn("[mixups] could not record the review answer:", error instanceof Error ? error.message : error);
	}
}

export function mixupLessonFor(seed = Date.now()): LessonPlan {
	const progress = progressStore.readSnapshot().record;
	return buildMixupLesson(entries(), progress.mixups, {
		seed,
		recent: new Set(progress.recent),
		frames: aspectFrames(),
		families: mixupFamiliesFor(activeProfile()),
	});
}

export function withOpenMixups<T extends LessonPlan>(plan: T): T {
	const record = progressStore.readSnapshot().record.mixups;
	if (!record || plan.focus === "mixups") return plan;
	let lexicon: ReturnType<typeof mixupLexicon> | null = null;
	for (const item of plan.items) {
		if (item.pair || item.form) continue;
		const open = openMixupFor(record, item.slug);
		if (open) {
			lexicon ??= getMixupLexicon();
			if (lexicon) item.pair = { id: open.key, ...mixupRule(open, lexicon) };
		}
	}
	return plan;
}
