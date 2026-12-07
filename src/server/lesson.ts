/**
 * Lesson + progress service (redesign) — behind /lesson,
 * /api/lesson and /api/progress. Lessons are built locally from the
 * lexicon (core/lesson.ts), so a rep never waits on a model. Finishing a
 * lesson records XP and the day, and every missed word goes into the
 * spaced-review deck, so the lesson and the review loop feed each other.
 */

import { activeProfile } from "../../config.ts";
import { loadLexicon } from "../agent/lexicon.ts";
import { processWide } from "../core/process-wide.ts";
import {
	buildBlitz,
	buildLesson,
	CONTRAST,
	isUnitId,
	lessonScore,
	streakOf,
	DAYS_IN_WEEK,
	unitDone,
	unitLevel,
	unitProgress,
	unitStage,
	allUnits,
	xpLevel,
	type ItemKind,
	type LessonFocus,
	type LessonPlan,
	type RepVerdict,
	type UnitId,
	type UnitStage,
} from "../core/lesson.ts";
import { addMinutes, sessionMs, type TimedActivity } from "../core/active-time.ts";
import { pairsLessonFor } from "../core/aspect-tasks.ts";
import { firstTryOf, recordFirstTry, type FirstAnswer, type FirstTryCount } from "../core/first-try.ts";
import type { UnitKind } from "../core/lesson.ts";
import { weakestGender, type AtlasGender } from "../core/grammar.ts";
import { captionLanguageName } from "../core/language.ts";
import { activeLanguage } from "./active-language.ts";
import { dayKey, type LexiconEntry } from "../core/review.ts";
import {
	CEFR_ORDER,
	curriculumState,
	curriculumUnit,
	dailyPlan,
	GUIDED_HOURS,
	hoursDone,
	nextLessonUnit,
	projection,
	STAGES,
	type Cefr,
	type CurriculumState,
	type DailyPlan,
	type Projection,
} from "../core/curriculum.ts";
import { examSummaries, type ExamSummary } from "../core/exam.ts";
import {
	DEFAULT_DAYS_PER_WEEK,
	bridgeLanguages,
	parallelsOn,
	isLang,
	normalizeLangLevel,
	MAX_EXPLAIN,
	MAX_LANGUAGES,
	MAX_PURPOSE_NOTE,
	MAX_OTHER_LANGUAGE_LENGTH,
	MAX_OTHER_LANGUAGES,
	type Lang,
	type LangLevel,
	isPrior,
	isPurpose,
	MAX_MINUTES,
	MAX_PURPOSES,
	purposeScenes,
	placementTier,
	xpForPlan,
	type PlacementOutcome,
} from "../core/onboarding.ts";
import { strandBalance, type StrandBalance } from "../core/strands.ts";
import type { TrajectoryDay, TrajectoryInput } from "../core/trajectory.ts";
import { carriedTasks, doneInLedger, RECENT_DAYS, type DayPlanSnapshot } from "../core/carry-over.ts";
import { isoDaysBetween } from "../core/dated-scene.ts";
import {
	RAMP_GAP_THRESHOLD_DAYS,
	resolveReturnRamp,
	type ReturnRampRecord,
	type ReturnRampView,
} from "../core/return-ramp.ts";
import { appendLessonLog, type LessonLogRep } from "../store/corpus.ts";
import {
	clearWeak,
	flagWeak,
	lessonFlagsWeak,
	tallyWeak,
	weakSpotList,
	type WeakSpotSummary,
} from "../core/weak-spots.ts";
import { defaultGoal, progressStore, type DayRecord, type GoalRecord, type ProgressRecord } from "../store/progress.ts";
import { analysisStore } from "../store/analysis.ts";
import { knownWordStore } from "../store/known-words.ts";
import { stampEvidence, syncStamps, type StampReport } from "./stamps.ts";
import type { StampState, TrailLog } from "../core/stamps.ts";
import { reviewStore } from "../store/review.ts";
import { storyStore } from "../store/stories.ts";
import { planStoryTitle } from "./reading.ts";
import { videoStore } from "../store/videos.ts";
import { coverageKind, watchMinutes } from "../core/watch.ts";
import { afterPlan, type AfterPlan } from "../core/after-plan.ts";
import { LISTEN_MINUTES } from "../core/listen.ts";
import { mixupList, type MixupSummary } from "../core/mixups.ts";
import { refreshSnapshotIfStale, slippingUnits } from "./mistakes-snapshot.ts";
import { personalLessonFor, personalPlanEntry } from "./personal.ts";
import { lessonMixupEvent, mixupLessonFor, noteMixups, withOpenMixups } from "./mixups.ts";
import { enqueueWords, reviewStatus } from "./review.ts";

const RECENT_CAP = 240;
/** Days of history the trajectory draws. */
const TRAJECTORY_DAYS = 120;

function entries() {
	return loadLexicon()?.entries ?? [];
}

export function lessonSeed(unit: UnitId, gender?: AtlasGender, now = new Date()): number {
	const rec = progressStore.readSnapshot().record.units[unit];
	const sitting = `${unit}:${gender ?? ""}:${rec?.lessons ?? 0}:${rec?.reps ?? 0}:${dayKey(now)}`;
	// FNV-1a, 32 bit: the offset basis and the prime are the published ones.
	let hash = 2166136261;
	for (let i = 0; i < sitting.length; i++) hash = Math.imul(hash ^ sitting.charCodeAt(i), 16777619);
	return hash >>> 0;
}

export function lessonFor(
	unit: UnitId,
	seed = Date.now(),
	opts?: { gender?: AtlasGender; stage?: UnitStage; warmup?: boolean },
): LessonPlan {
	const info = allUnits().find((u) => u.id === unit)!;
	const progress = progressStore.readSnapshot().record;
	if (info.kind === "pairs")
		return withKnown(
			pairsLessonFor(entries(), unit, {
				seed,
				recent: new Set(progress.recent),
				...(opts?.warmup ? { length: 6 } : {}),
			}),
		);
	const rec = progress.units[unit];
	const stage = opts?.stage ?? unitStage(rec?.lessons ?? 0, rec && rec.reps > 0 ? rec.correct / rec.reps : null);
	const grammar = allUnits()
		.filter((u) => u.kind !== "words" && u.kind !== "pairs" && !u.union && !u.pattern)
		.map((u) => u.id);
	const reached = (u: UnitId) => (progress.units[u]?.lessons ?? 0) > 0 || grammar.indexOf(u) < grammar.indexOf(unit);
	const contrast = (CONTRAST[unit] ?? []).filter(reached);
	const others = grammar.filter((u) => u !== unit && !contrast.includes(u) && (progress.units[u]?.lessons ?? 0) > 0);
	const mix =
		opts?.warmup || info.kind === "words" || info.union || info.pattern || opts?.gender
			? []
			: [...contrast, ...others].slice(0, 3);
	const weakGender = opts?.gender ? undefined : (weakestGender(rec?.byGender) ?? undefined);
	return withOpenMixups(
		withKnown({
			...buildLesson(entries(), unit, {
				seed,
				recent: new Set(progress.recent),
				stage,
				mix,
				gender: opts?.gender,
				weakGender,
				warmup: opts?.warmup,
			}),
			bridges: parallelsOn(progress.goal) ? bridgeLanguages(progress.goal) : [],
		}),
	);
}

export function applyKnownToLesson<T extends LessonPlan>(plan: T): T {
	return withKnown(plan);
}

function withKnown<T extends LessonPlan>(plan: T): T {
	const snapshot = reviewStore.readCardsSnapshot();
	for (const item of plan.items) {
		const own = snapshot.cards[item.id];
		let card = own;
		if (!card) {
			const sameSlug = snapshot.bySlug.get(item.slug);
			if (sameSlug && sameSlug.length > 0) {
				card = sameSlug[0];
				for (let index = 1; index < sameSlug.length; index++) {
					if (sameSlug[index]!.reps > card!.reps) card = sameSlug[index];
				}
			}
		}
		item.known = card ? { state: card.state, due: card.due, reps: card.reps } : null;
	}
	return plan;
}

/** The Mix-ups lesson (src/core/mixups.ts), with what the deck knows of each word. */
export function mixupsFor(seed = Date.now()): LessonPlan {
	return withKnown(mixupLessonFor(seed));
}

/** The personal lesson (src/core/personal.ts), with what the deck knows of each word. */
export function personalFor(seed = Date.now()): LessonPlan {
	return withKnown(personalLessonFor(seed));
}

/** Blitz runs over the units you have started (at least the first three). */
export function blitzFor(seed = Date.now()): LessonPlan {
	const progress = progressStore.read();
	const started = allUnits()
		.filter(
			(u) =>
				u.kind !== "words" && u.kind !== "pairs" && !u.union && !u.pattern && (progress.units[u.id]?.lessons ?? 0) > 0,
		)
		.map((u) => u.id);
	const firstGrammar = allUnits()
		.filter((u) => !u.kind || u.kind === "grammar")
		.filter((u) => !u.union && !u.pattern)
		.slice(0, 3)
		.map((u) => u.id);
	const units = started.length >= 2 ? started : firstGrammar;
	return {
		...buildBlitz(entries(), units, seed),
		bridges: parallelsOn(progress.goal) ? bridgeLanguages(progress.goal) : [],
	};
}

export interface RepResult {
	itemId: string;
	slug: string;
	kind: ItemKind;
	verdict: RepVerdict;
	/** Right on the second try, after the hint. */
	assisted?: boolean;
	/** The first answer, before any cue (src/core/first-try.ts): the rep's
	 *  first try, which the grammar atlas and the tutor read. */
	first?: FirstAnswer;
	/** Time from presentation to first submission in milliseconds. */
	latencyMs?: number;
	/** What the learner saw and wrote — kept in the lesson log
	 *  (data/profiles/<language>/lessons/<day>.jsonl, store/corpus.ts) so a
	 *  lesson is a record, not just a score. Absent on old clients. */
	detail?: {
		unit?: string;
		/** A form-reading task (grid, cue): no first try and no mix-up. */
		task?: "grid" | "cue";
		lemma?: string;
		gloss?: string;
		sentence?: string;
		translation?: string;
		answer?: string;
		given?: string;
		hint?: string;
		trigger?: string;
		options?: string[];
		mixed?: boolean;
		again?: boolean;
		latencyMs?: number;
	};
}

interface LessonResultInput {
	unit: UnitId;
	mode: "lesson" | "blitz";
	/** A Mix-ups or personal lesson: counts XP, the day and the mix-ups, never a unit. */
	focus?: LessonFocus;
	reps: RepResult[];
	ms?: number;
	/** Active milliseconds since the last send (src/core/active-time.ts);
	 *  what the day's minutes count, `ms` stays the wall-clock for the log. */
	activeMs?: number;
	tz?: number;
	/** The outbox's id for this lesson (components/lesson/outbox.ts). A save
	 *  with an id already recorded is answered, not counted again. */
	clientId?: string;
}

interface LessonOutcome {
	xp: number;
	correct: number;
	total: number;
	perfect: boolean;
	/** Missed words now queued in the review deck. */
	queued: string[];
	newBest?: number;
	/** Stamps earned by this save (src/core/stamps.ts), for the end screen. */
	newStamps?: StampState[];
	summary: ProgressSummary;
	/** A retry of a save already recorded: this is the first answer, again. */
	duplicate?: boolean;
}

function today(tz?: number, now = new Date()) {
	return dayKey(now, tz);
}

function dayOf(p: ProgressRecord, key: string): DayRecord {
	p.days[key] ??= { xp: 0, lessons: 0, reps: 0, reviews: 0 };
	return p.days[key]!;
}

/** How many recent lesson saves are remembered by id, for retries. */
const ACK_CAP = 200;

export function recordLesson(input: LessonResultInput, now = new Date()): LessonOutcome {
	const p = progressStore.read();
	const prior = input.clientId ? p.lessonAcks?.find((a) => a.id === input.clientId) : undefined;
	if (prior) return { ...prior.outcome, duplicate: true, summary: progressSummary(input.tz, now) };
	const day = dayOf(p, today(input.tz, now));
	const stampsBefore = { ...(p.stamps ?? {}) };
	const { xp, correct, total, perfect } = lessonScore(input.reps, input.mode);
	// A Mix-ups or personal lesson is built from targets, not a unit: its
	// reps count toward no drill and no unit, only the day, XP and the mix-ups.
	const focused = input.focus !== undefined;
	if (
		input.mode === "lesson" &&
		!focused &&
		total > 0 &&
		(!day.lessonUnit || !isUnitId(day.lessonUnit) || (day.units?.[day.lessonUnit] ?? 0) === 0)
	) {
		const goal = p.goal ?? defaultGoal();
		day.lessonUnit = nextLessonUnit(curriculumState(p.units, goal.level, { startChapter: goal.startChapter }));
	}
	// Each rep's first try goes to the drill it practiced (a mixed lesson
	// counts toward the cases it drilled). This runs before `unit` is read:
	// recordFirstTry returns a new record, and `unit` must be that one.
	const tries = input.reps.map((r) => (focused ? { count: null } : repTry(r)));
	for (const { count } of tries) {
		if (count) p.units[count.unit] = recordFirstTry(p.units[count.unit] ?? { lessons: 0, reps: 0, correct: 0 }, count);
	}
	noteMixups(
		p,
		input.reps.flatMap((r) => lessonMixupEvent(r, now.toISOString()) ?? []),
	);
	const unit = focused ? null : (p.units[input.unit] ??= { lessons: 0, reps: 0, correct: 0 });
	let newBest: number | undefined;
	if (focused) {
		if (total > 0) day[input.focus!] = (day[input.focus!] ?? 0) + 1;
	} else if (input.mode === "lesson") {
		if (total > 0) {
			unit!.lessons++;
			day.lessons++;
			if (perfect) day.perfect = (day.perfect ?? 0) + 1;
			day.units ??= {};
			day.units[input.unit] = (day.units[input.unit] ?? 0) + 1;
		}
	} else {
		day.blitz = (day.blitz ?? 0) + 1;
		if (correct > (p.bestBlitz ?? 0)) {
			p.bestBlitz = correct;
			newBest = correct;
		}
	}
	addMinutes(day, input.mode === "blitz" ? "blitz" : "lesson", sessionMs(input));
	if (unit) {
		unit.reps += total;
		unit.correct += correct;
		unit.lastAt = now.toISOString();
	}
	// The weak-spots record (src/core/weak-spots.ts): every lesson rep counts
	// against a flagged unit, and a unit under the bar gets flagged.
	if (unit && input.mode === "lesson" && total > 0) {
		const t = tallyWeak(p.weak ?? {}, input.unit, correct, total - correct, now);
		p.weak = t.weak;
		// This lesson under the bar flags the unit (a lesson just mended is not re-flagged by its own reps).
		if (!t.mended && !p.weak[input.unit] && lessonFlagsWeak(total, correct)) {
			p.weak = flagWeak(
				p.weak,
				input.unit,
				"lesson",
				`${Math.round((correct / total) * 100)}% right in lesson ${unit.lessons}`,
				now,
			);
		}
	}
	day.reps += total;
	day.xp += xp;
	p.xp += xp;
	p.recent = [...p.recent, ...input.reps.map((r) => r.itemId.replace(/~again$/, ""))].slice(-RECENT_CAP);
	// Every miss goes to the review deck — the lesson and the deck feed each other.
	const missed = [...new Set(input.reps.filter((r) => r.verdict !== "exact" || r.assisted).map((r) => r.slug))];
	const queued = missed.length ? enqueueWords(missed, now) : [];
	const outcome = { xp, correct, total, perfect, queued, newBest };
	if (input.clientId) p.lessonAcks = [...(p.lessonAcks ?? []), { id: input.clientId, outcome }].slice(-ACK_CAP);
	progressStore.write(p);
	// The lesson itself — every sentence and answer — goes to the corpus
	// log; progress.json keeps only the totals.
	try {
		appendLessonLog({
			id: `lesson_${now.getTime().toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
			at: now.toISOString(),
			day: today(input.tz, now),
			unit: input.focus ?? input.unit,
			mode: input.focus ?? input.mode,
			ms: input.ms,
			xp,
			correct,
			total,
			perfect,
			queued,
			reps: input.reps.map((r, i) => logRep(r, tries[i]!)),
		});
	} catch (err) {
		console.warn("[lesson] could not append the lesson log:", err instanceof Error ? err.message : err);
	}
	// The plan reads the saved analysis's trends, so an old snapshot is renewed.
	refreshSnapshotIfStale(now);
	const summary = progressSummary(input.tz, now);
	const newStamps = summary.stamps.all.filter((st) => st.earned && !(st.id in stampsBefore));
	return { ...outcome, ...(newStamps.length ? { newStamps } : {}), summary };
}

const tag = () => activeLanguage().tag;

/** A rep's first try, located from the lexicon here: the word's entry, and
 *  the try it counts as (null when it counts toward nothing). The slip and
 *  the gender come from the dictionary, not from the client. */
function repTry(r: RepResult): { entry?: LexiconEntry; count: FirstTryCount | null } {
	const entry = loadLexicon()?.bySlug.get(r.slug);
	const d = r.detail;
	if (!entry || !d?.unit || d.answer === undefined || d.task) return { entry, count: null };
	return {
		entry,
		count: firstTryOf({ kind: r.kind, unit: d.unit, again: d.again, first: r.first, answer: d.answer, entry }, tag()),
	};
}

/** One rep for the lesson log. A lesson rep passes its lexicon entry and first try; placement reps pass neither. */
function logRep(
	r: RepResult,
	{ entry, count }: { entry?: LexiconEntry; count?: FirstTryCount | null } = {},
): LessonLogRep {
	const d = r.detail ?? {};
	return {
		itemId: r.itemId,
		kind: r.kind,
		unit: d.unit ?? "",
		slug: r.slug,
		lemma: d.lemma ?? "",
		gloss: d.gloss ?? "",
		sentence: d.sentence ?? "",
		translation: d.translation ?? "",
		answer: d.answer ?? "",
		given: d.given ?? "",
		verdict: r.verdict,
		assisted: r.assisted === true,
		...(d.hint ? { hint: d.hint } : {}),
		...(d.trigger ? { trigger: d.trigger } : {}),
		...(d.options ? { options: d.options } : {}),
		...(d.mixed ? { mixed: true } : {}),
		...(d.again ? { again: true } : {}),
		...(entry?.gender ? { gender: entry.gender } : {}),
		...(r.first ? { first: r.first } : {}),
		...(count?.slip ? { slip: count.slip } : {}),
	};
}

/** A review answer counts toward XP and the day (called by /api/review). */
export function recordReviewXp(
	verdict: RepVerdict,
	tz?: number,
	now = new Date(),
	ms?: number,
	activeMs?: number,
): number {
	const p = progressStore.read();
	const day = dayOf(p, today(tz, now));
	const xp = verdict === "exact" ? 8 : verdict === "accents" ? 4 : 1;
	day.xp += xp;
	day.reviews++;
	addMinutes(day, "review", sessionMs({ ms, activeMs }));
	p.xp += xp;
	progressStore.write(p);
	return xp;
}

/** Active time that no finished session carries: a lesson or card left
 *  unfinished, a tab closed mid-session (the client sends it on leaving).
 *  Adds minutes only; counts and XP wait for a session that finishes. */
export function recordActiveTime(activity: TimedActivity, ms: number, tz?: number, now = new Date()): number {
	const p = progressStore.read();
	const day = dayOf(p, today(tz, now));
	const added = addMinutes(day, activity, ms);
	progressStore.write(p);
	return added;
}

export function recordSound(
	id: string,
	clear: number,
	scored: number,
	ms: number,
	tz?: number,
	now = new Date(),
): boolean {
	if (curriculumUnit(id)?.kind !== "sound") return false;
	const p = progressStore.read();
	const unit = (p.units[id] ??= { lessons: 0, reps: 0, correct: 0 });
	unit.lessons += 1;
	unit.reps += scored;
	unit.correct += Math.min(clear, scored);
	unit.lastAt = now.toISOString();
	addMinutes(dayOf(p, today(tz, now)), "speak", ms);
	progressStore.write(p);
	return true;
}

type Activity = "talk" | "story" | "tutor";

/** A Talk, a Story or a tutor unit's session was started: the day's plan
 *  counts it as the speaking task; a tutor unit counts the session toward
 *  the unit (TUTOR_SESSIONS of them complete it). */
export function recordActivity(activity: Activity, unit?: string, tz?: number, now = new Date()): ProgressSummary {
	const p = progressStore.read();
	const day = dayOf(p, today(tz, now));
	if (activity === "talk") day.talks = (day.talks ?? 0) + 1;
	else if (activity === "story") day.stories = (day.stories ?? 0) + 1;
	else {
		day.tutors = (day.tutors ?? 0) + 1;
		if (unit && curriculumUnit(unit)?.kind === "tutor") {
			const u = (p.units[unit] ??= { lessons: 0, reps: 0, correct: 0 });
			u.lessons++;
			u.lastAt = now.toISOString();
		}
	}
	progressStore.write(p);
	return progressSummary(tz, now);
}

export interface UnitSummary {
	id: UnitId;
	title: string;
	tagline: string;
	glyph: string;
	rule: string;
	/** The unit kind: grammar, words or pairs (the Today tile labels words lessons). */
	kind?: UnitKind;
	/** The Slovak linguistic term the unit names, when it has one. */
	slovakTerm?: string;
	lessons: number;
	/** Reps answered in this unit, and the share right — the evidence the
	 *  path shows instead of a guessed level. */
	reps: number;
	level: number;
	/** 0..1 toward completion (see unitDone). */
	progress: number;
	done: boolean;
	accuracy: number | null;
}

export interface ProgressSummary {
	xp: number;
	level: { level: number; into: number; span: number };
	todayXp: number;
	dailyGoal: number;
	/** XP earned per hour of measured study, over the days that have measured minutes; null under an hour of it. `dailyGoal` is the plan's minutes at this rate (a typical one while it is null). */
	xpPerHour: number | null;
	streak: { days: number; restUsed: boolean; activeToday: boolean };
	/** The last 7 days, oldest first, for the week strip. */
	week: Array<{ day: string; xp: number }>;
	units: UnitSummary[];
	/** The unit the Continue button opens. */
	next: UnitId;
	bestBlitz: number;
	review: { due: number; newLeft: number; total: number; available: boolean };
	/** The whole A1→B2 map and where the learner stands on it. */
	curriculum: CurriculumState;
	/** Today's tasks on that map. */
	plan: DailyPlan;
	returnRamp?: ReturnRampView | null;
	/** What Today offers once the plan is done (src/core/after-plan.ts). */
	afterPlan: AfterPlan;
	goal: GoalRecord;
	projection: Projection;
	/** This week's minutes by Nation's four strands, against a quarter each. */
	balance: StrandBalance;
	/** What the projected graph draws from (src/core/trajectory.ts). */
	trajectory: TrajectoryInput;
	/** The units on record as weak spots (src/core/weak-spots.ts), most urgent first. */
	weakSpots: WeakSpotSummary[];
	/** Pairs of words on record as mix-ups and probes (src/core/mixups.ts): open ones first. */
	mixups: MixupSummary[];
	/** Each chapter's exam on record (src/core/exam.ts), by chapter id. */
	exams: Record<string, ExamSummary>;
	/** The goal's daily minutes against what the last `windowDays` days logged. */
	pace: { goalMinutes: number; plannedMinutes: number; logged: number; windowDays: number; dailyAverage: number };
	/** Unfinished plan tasks from the last RECENT_DAYS days (src/core/carry-over.ts). */
	backlog: number;
	/** Minutes practiced today. */
	todayMinutes: number;
	/** Review cards answered at least once whose score is 80 or more (calculateRetention: the scheduler's stability less a lapse penalty, the app's own heuristic). Not a vocabulary size: it counts deck cards, not words outside the deck. */
	wordsKnown: number;
	/** The stamp book (src/core/stamps.ts, src/server/stamps.ts). */
	stamps: StampReport;
	/** The trail log: the totals, every one an outcome. */
	log: TrailLog;
}

function pendingWatch(day: string):
	| {
			id: string;
			title: string;
			minutes: number;
			coverage?: number;
			estimated?: boolean;
			captionLang?: string;
			chosen?: boolean;
	  }
	| undefined {
	try {
		const watches = videoStore.watchesSnapshot().entries;
		const library = videoStore.listSnapshot().entries;
		let todays: (typeof watches)[number] | undefined;
		const watched = new Set<string>();
		for (const watch of watches) {
			watched.add(watch.videoId);
			if (watch.day === day) todays = watch;
		}
		const chosen = videoStore.chosenFor(day);
		let video =
			(todays ? library.find((entry) => entry.id === todays!.videoId) : undefined) ??
			(chosen ? library.find((entry) => entry.id === chosen) : undefined);
		if (!video) {
			for (let index = library.length - 1; index >= 0; index--) {
				if (!watched.has(library[index]!.id)) {
					video = library[index];
					break;
				}
			}
		}
		if (!video && process.env.NODE_ENV !== "test") {
			void import("./discover.ts")
				.then((discover) => {
					discover.refreshIfStale();
					discover.keepOneReady();
				})
				.catch(() => {});
		}
		return video
			? {
					id: video.id,
					title: video.title,
					minutes: watchMinutes(video.durationSec),
					...(video.id === chosen ? { chosen: true } : {}),
					...(coverageKind(video) === "none"
						? { captionLang: captionLanguageName(video.trackLang!) }
						: { coverage: video.coverage, ...(coverageKind(video) === "estimated" ? { estimated: true } : {}) }),
				}
			: undefined;
	} catch {
		return undefined;
	}
}

function unwatchedVideo(): { id: string; title: string; minutes: number } | undefined {
	try {
		const watched = new Set(videoStore.watchesSnapshot().entries.map((watch) => watch.videoId));
		const library = videoStore.listSnapshot().entries;
		for (let index = library.length - 1; index >= 0; index--) {
			const video = library[index]!;
			if (!watched.has(video.id)) {
				return { id: video.id, title: video.title, minutes: watchMinutes(video.durationSec) };
			}
		}
		return undefined;
	} catch {
		return undefined;
	}
}

interface ProgressSummaryCacheEntry {
	stamp: string;
	validUntilMs: number;
	summary: ProgressSummary;
}

const progressSummaryCache = processWide(
	"server.lesson.progressSummary",
	() => new Map<string, ProgressSummaryCacheEntry>(),
);

function dayOfYearOf(key: string): number {
	const [year, month, day] = key.split("-").map(Number) as [number, number, number];
	return Math.floor((Date.UTC(year, month - 1, day) - Date.UTC(year, 0, 1)) / 86_400_000);
}

export function progressSummary(tz?: number, now = new Date()): ProgressSummary {
	const profile = activeProfile();
	const key = today(tz, now);
	const nowMs = now.getTime();
	const progressSnapshot = progressStore.readSnapshot();
	const cardsSnapshot = reviewStore.readCardsSnapshot();
	const logSnapshot = reviewStore.readLogSummarySnapshot(nowMs - 2 * 86_400_000);
	const metaSnapshot = reviewStore.readMetaSnapshot();
	const knownSnapshot = knownWordStore.readSnapshot();
	const storyReadsSnapshot = storyStore.readsSnapshot();
	const storyListSnapshot = storyStore.listSnapshot();
	const videoListSnapshot = videoStore.listSnapshot();
	const videoWatchesSnapshot = videoStore.watchesSnapshot();
	const analysisSnapshot = analysisStore.readSnapshot();

	const cacheKey = `${profile}|${key}|${tz ?? "local"}`;
	const stamp = [
		progressSnapshot.generation,
		cardsSnapshot.generation,
		logSnapshot.generation,
		metaSnapshot.generation,
		knownSnapshot.generation,
		storyReadsSnapshot.generation,
		storyListSnapshot.generation,
		videoListSnapshot.generation,
		videoWatchesSnapshot.generation,
		analysisSnapshot.generation,
		videoStore.chosenFor(key) ?? "",
	].join(":");
	const cached = progressSummaryCache.get(cacheKey);
	if (cached && cached.stamp === stamp && nowMs < cached.validUntilMs) {
		return cached.summary;
	}

	let record: ProgressRecord = progressSnapshot.record as ProgressRecord;
	let mutated = false;
	const ensureMutable = (): ProgressRecord => {
		if (!mutated) {
			record = structuredClone(progressSnapshot.record);
			mutated = true;
		}
		return record;
	};

	const active = new Set(
		Object.entries(record.days)
			.filter(
				([, dayRecord]) =>
					dayRecord.xp > 0 || (dayRecord.talks ?? 0) + (dayRecord.stories ?? 0) + (dayRecord.tutors ?? 0) > 0,
			)
			.map(([dayKeyValue]) => dayKeyValue),
	);
	const week: Array<{ day: string; xp: number }> = [];
	for (let offset = 6; offset >= 0; offset--) {
		const dayValue = dayKey(new Date(nowMs - offset * 86_400_000), tz);
		week.push({ day: dayValue, xp: record.days[dayValue]?.xp ?? 0 });
	}
	const units: UnitSummary[] = allUnits().map((unit) => {
		const unitRecord = record.units[unit.id];
		const lessons = unitRecord?.lessons ?? 0;
		const accuracy = unitRecord && unitRecord.reps > 0 ? unitRecord.correct / unitRecord.reps : null;
		return {
			id: unit.id,
			title: unit.title,
			tagline: unit.tagline,
			glyph: unit.glyph,
			rule: unit.rule,
			kind: unit.kind,
			slovakTerm: unit.slovakTerm,
			lessons,
			reps: unitRecord?.reps ?? 0,
			level: unitLevel(lessons),
			progress: unitProgress(lessons, accuracy),
			done: unitDone(lessons, accuracy),
			accuracy,
		};
	});
	const goal = record.goal ?? defaultGoal();
	const curriculum = curriculumState(record.units, goal.level, { startChapter: goal.startChapter });
	const next = nextLessonUnit(curriculum);
	const reviewState = reviewStatus(now, tz, { mint: false });
	const review = {
		due: reviewState.counts.due + reviewState.counts.learning,
		newLeft: reviewState.counts.newLeft,
		total: reviewState.counts.total,
		available: reviewState.available,
	};
	const todayEntry = record.days[key];
	const pinnedLesson =
		todayEntry?.lessonUnit && isUnitId(todayEntry.lessonUnit) && (todayEntry.units?.[todayEntry.lessonUnit] ?? 0) > 0
			? todayEntry.lessonUnit
			: undefined;
	const earlier: DayPlanSnapshot[] = [];
	for (let offset = 1; offset <= RECENT_DAYS; offset++) {
		const dayValue = dayKey(new Date(nowMs - offset * 86_400_000), tz);
		const dayRecord = record.days[dayValue];
		if (dayRecord?.planned) {
			earlier.push({
				day: dayValue,
				tasks: dayRecord.planned.map((task) => ({ ...task, done: task.done || doneInLedger(task.id, dayRecord) })),
			});
		}
	}
	const rawCarried = carriedTasks(earlier, key, new Set(), { maxMissedDays: Infinity });
	const snapshotCarried = carriedTasks(earlier, key, new Set());
	const priorActiveDays = [...active].filter((day) => day < key).sort();
	const lastActiveDay = priorActiveDays.at(-1) ?? null;
	const missedDays = lastActiveDay ? Math.max(0, isoDaysBetween(lastActiveDay, key) - 1) : 0;
	const todayLoggedMinutes = Math.round(todayEntry?.minutes ?? 0);
	const rampEligible = Boolean(goal.onboardedAt) || priorActiveDays.length > 0;
	const initialRamp = rampEligible
		? resolveReturnRamp({
				stored: record.returnRamp,
				activeDays: active,
				today: key,
				goalMinutes: goal.minutesPerDay,
				todayMinutes: todayLoggedMinutes,
				todayPlanDone: false,
				clearedCarryOver: 0,
			})
		: { nextRecord: record.returnRamp, view: null };
	const clearAllCarryOver =
		missedDays >= RAMP_GAP_THRESHOLD_DAYS || (initialRamp.view?.reason === "return" && initialRamp.view.day === 1);
	const carried = clearAllCarryOver ? [] : snapshotCarried;
	const clearedCarryOver = Math.max(0, rawCarried.length - carried.length);
	const plan = dailyPlan({
		state: curriculum,
		evidence: record.units,
		day: {
			units: todayEntry?.units ?? {},
			reviews: todayEntry?.reviews ?? 0,
			blitz: todayEntry?.blitz ?? 0,
			mixups: todayEntry?.mixups ?? 0,
			personal: todayEntry?.personal ?? 0,
			talks: todayEntry?.talks ?? 0,
			stories: todayEntry?.stories ?? 0,
			tutors: todayEntry?.tutors ?? 0,
			reads: todayEntry?.reads ?? 0,
			listens: todayEntry?.listens ?? 0,
			watches: todayEntry?.watches ?? 0,
			speaks: todayEntry?.speaks ?? 0,
			rereads: todayEntry?.rereads ?? 0,
			fasts: todayEntry?.fasts ?? 0,
		},
		review,
		minutesPerDay: goal.minutesPerDay,
		next,
		lessonUnit: pinnedLesson,
		dayOfYear: dayOfYearOf(key),
		scenes: purposeScenes(goal.purposes ?? []),
		weak: weakSpotList(record.weak).map((weakSpot) => weakSpot.unit),
		mixups: mixupList(record.mixups)
			.filter((mixup) => mixup.status === "active")
			.map((mixup) => mixup.words),
		worse: slippingUnits(),
		personal: personalPlanEntry(now) ?? undefined,
		reread: storyReadsSnapshot.entries.some((entry) => entry.day < key),
		watch: pendingWatch(key),
		story: planStoryTitle(key),
		carried: carried.map((item) => ({ id: item.id, from: item.from })),
		...(initialRamp.view ? { ramp: { day: initialRamp.view.day, minutes: initialRamp.view.todayMinutes } } : {}),
	});
	const todayPlanDone = plan.total > 0 && plan.done >= plan.total;
	const resolvedRamp = rampEligible
		? resolveReturnRamp({
				stored: record.returnRamp,
				activeDays: active,
				today: key,
				goalMinutes: goal.minutesPerDay,
				todayMinutes: todayLoggedMinutes,
				todayPlanDone,
				clearedCarryOver,
			})
		: { nextRecord: record.returnRamp, view: null };
	if (JSON.stringify(record.returnRamp) !== JSON.stringify(resolvedRamp.nextRecord)) {
		const mutable = ensureMutable();
		if (resolvedRamp.nextRecord === undefined) delete mutable.returnRamp;
		else mutable.returnRamp = resolvedRamp.nextRecord;
	}
	const snapshot = plan.tasks.map((task) => ({ id: task.id, title: task.title, done: task.done }));
	if (JSON.stringify(todayEntry?.planned) !== JSON.stringify(snapshot)) {
		const mutable = ensureMutable();
		const mutableToday = (mutable.days[key] ??= { xp: 0, lessons: 0, reps: 0, reviews: 0 });
		mutableToday.planned = snapshot;
	}
	const backlog = plan.tasks.filter((task) => task.from).length;
	const recentMinutes: number[] = [];
	for (let offset = 13; offset >= 0; offset--) {
		recentMinutes.push(record.days[dayKey(new Date(nowMs - offset * 86_400_000), tz)]?.minutes ?? 0);
	}
	const balance = strandBalance(week.map((item) => record.days[item.day]).filter((item): item is DayRecord => !!item));
	const stageIds = new Set(
		STAGES.filter((stage) => CEFR_ORDER.indexOf(stage.level) <= CEFR_ORDER.indexOf(goal.level)).map(
			(stage) => stage.id,
		),
	);
	const toTarget = curriculum.chapters.filter((chapter) => stageIds.has(chapter.stage));
	let wordsNow = 0;
	for (const card of cardsSnapshot.list) {
		if (!card.suspended) wordsNow += 1;
	}
	const hoursNow = Math.round(hoursDone(curriculum) * 100) / 100;
	const unitsNow = curriculum.chapters.reduce((count, chapter) => count + chapter.doneCount, 0);
	const currentToday = record.days[key];
	if (
		currentToday?.hoursDone !== hoursNow ||
		currentToday?.unitsDone !== unitsNow ||
		currentToday?.words !== wordsNow
	) {
		const mutable = ensureMutable();
		const mutableToday = (mutable.days[key] ??= { xp: 0, lessons: 0, reps: 0, reviews: 0 });
		mutableToday.hoursDone = hoursNow;
		mutableToday.unitsDone = unitsNow;
		mutableToday.words = wordsNow;
	}
	const trajectoryDays: TrajectoryDay[] = [];
	for (let offset = TRAJECTORY_DAYS - 1; offset >= 0; offset--) {
		const dayValue = dayKey(new Date(nowMs - offset * 86_400_000), tz);
		const dayRecord = record.days[dayValue];
		trajectoryDays.push({
			day: dayValue,
			minutes: dayRecord?.minutes ?? 0,
			lessons: Object.values(dayRecord?.units ?? {}).reduce((left, right) => left + right, 0),
			hours: dayRecord?.hoursDone ?? null,
			units: dayRecord?.unitsDone ?? null,
			words: dayRecord?.words ?? null,
			...((dayRecord?.minutesBy?.placement ?? 0) > 0 ? { placed: true } : {}),
		});
	}
	let loggedRecent = 0;
	for (let offset = 0; offset < RECENT_DAYS; offset++) {
		loggedRecent += record.days[dayKey(new Date(nowMs - offset * 86_400_000), tz)]?.minutes ?? 0;
	}
	const streak = streakOf(active, key, Math.max(0, DAYS_IN_WEEK - (goal.daysPerWeek ?? DEFAULT_DAYS_PER_WEEK)));
	const { evidence, log } = stampEvidence(record, curriculum, balance, streak.days, active);
	const timed = Object.values(record.days).filter((dayRecord) => (dayRecord.minutes ?? 0) > 0);
	const timedMinutes = timed.reduce((count, dayRecord) => count + (dayRecord.minutes ?? 0), 0);
	const xpPerHour =
		timedMinutes >= 60
			? Math.round((timed.reduce((count, dayRecord) => count + (dayRecord.xp ?? 0), 0) / timedMinutes) * 60)
			: null;
	const stamps = syncStamps(
		mutated ? record : { ...record, stamps: record.stamps ? { ...record.stamps } : undefined },
		curriculum,
		evidence,
		key,
	);
	if (stamps.minted.length) {
		const mutable = ensureMutable();
		mutable.stamps = {
			...(mutable.stamps ?? {}),
			...Object.fromEntries(stamps.minted.map((stampItem) => [stampItem.id, key])),
		};
	}
	if (mutated) progressStore.write(record);
	const summary: ProgressSummary = {
		xp: record.xp,
		level: xpLevel(record.xp),
		todayXp: record.days[key]?.xp ?? 0,
		dailyGoal: xpForPlan(goal.minutesPerDay, xpPerHour),
		xpPerHour,
		streak,
		week,
		units,
		next,
		bestBlitz: record.bestBlitz ?? 0,
		review,
		curriculum,
		plan,
		returnRamp: resolvedRamp.view,
		afterPlan: afterPlan({
			video: unwatchedVideo(),
			listensToday: todayEntry?.listens ?? 0,
			listenMinutes: LISTEN_MINUTES,
		}),
		goal,
		projection: projection(curriculum, {
			target: goal.level,
			minutesPerDay: goal.minutesPerDay,
			daysPerWeek: goal.daysPerWeek ?? DEFAULT_DAYS_PER_WEEK,
			recentMinutes,
			now,
		}),
		balance,
		trajectory: {
			days: trajectoryDays,
			hoursDone: hoursNow,
			hoursTarget: GUIDED_HOURS[goal.level],
			unitsDone: unitsNow,
			unitsTotal: toTarget.reduce((count, chapter) => count + chapter.total, 0),
			wordsNow,
			goalMinutes: goal.minutesPerDay,
			goalDays: goal.daysPerWeek ?? DEFAULT_DAYS_PER_WEEK,
		},
		weakSpots: weakSpotList(record.weak),
		mixups: mixupList(record.mixups),
		exams: examSummaries(record.exams),
		pace: {
			goalMinutes: goal.minutesPerDay,
			plannedMinutes: plan.minutes,
			logged: Math.round(loggedRecent),
			windowDays: RECENT_DAYS,
			dailyAverage: Math.round(loggedRecent / RECENT_DAYS),
		},
		backlog,
		todayMinutes: Math.round(record.days[key]?.minutes ?? 0),
		wordsKnown: log.wordsKnown,
		stamps: stamps.report,
		log,
	};
	if (!mutated) {
		let nextDueBoundaryMs = nowMs + 60_000;
		for (const card of cardsSnapshot.list) {
			if (card.suspended || card.state === "new") continue;
			const dueAt = Date.parse(card.due);
			if (dueAt > nowMs && dueAt < nextDueBoundaryMs) nextDueBoundaryMs = dueAt;
		}
		progressSummaryCache.set(cacheKey, { stamp, validUntilMs: nextDueBoundaryMs, summary });
	}
	return summary;
}

export function dismissReturnRamp(tz?: number, now = new Date()): ProgressSummary {
	const p = progressStore.read();
	const key = dayKey(now, tz);
	const base: ReturnRampRecord = p.returnRamp ?? {
		reason: "start",
		startedDay: key,
		gapDays: 0,
		completedDays: [],
	};
	p.returnRamp = { ...base, dismissedDay: key };
	progressStore.write(p);
	return progressSummary(tz, now);
}

/**
 * Change the goal: the target level and planned minutes (the old inline
 * form) or the whole profile the setup wizard writes (purposes, the
 * languages, prior knowledge, days a week). Every field is
 * validated here; unknown values keep what was there. `onboardedAt` is
 * stamped the first time the wizard saves (or is skipped), so the Today
 * page stops redirecting to it.
 */
export function setGoal(
	goal: Partial<GoalRecord> & { onboarded?: boolean },
	tz?: number,
	now = new Date(),
): ProgressSummary {
	const p = progressStore.read();
	const cur = p.goal ?? defaultGoal();
	const level = goal.level && CEFR_ORDER.includes(goal.level) ? (goal.level as Cefr) : cur.level;
	const minutesPerDay =
		typeof goal.minutesPerDay === "number" && Number.isFinite(goal.minutesPerDay)
			? Math.max(5, Math.min(MAX_MINUTES, Math.round(goal.minutesPerDay)))
			: cur.minutesPerDay;
	const daysPerWeek =
		typeof goal.daysPerWeek === "number" && Number.isFinite(goal.daysPerWeek)
			? Math.max(1, Math.min(7, Math.round(goal.daysPerWeek)))
			: (cur.daysPerWeek ?? DEFAULT_DAYS_PER_WEEK);
	const next: GoalRecord = { ...cur, level, minutesPerDay, daysPerWeek };
	if (Array.isArray(goal.purposes))
		next.purposes = [...new Set(goal.purposes.filter(isPurpose))].slice(0, MAX_PURPOSES);
	if (typeof goal.purposeNote === "string") {
		const note = goal.purposeNote.trim().slice(0, MAX_PURPOSE_NOTE);
		if (note) next.purposeNote = note;
		else delete next.purposeNote;
	}
	if (typeof goal.showParallels === "boolean") {
		if (goal.showParallels) delete next.showParallels;
		else next.showParallels = false;
	}
	if (Array.isArray(goal.languages)) {
		next.languages = [...new Set(goal.languages.filter(isLang))].slice(0, MAX_LANGUAGES);
		delete next.firstLanguage;
		delete next.bridges;
	}
	if (goal.languageLevels && typeof goal.languageLevels === "object") {
		const known = next.languages ?? [];
		const levels: Partial<Record<Lang, LangLevel>> = {};
		for (const [k, v] of Object.entries(goal.languageLevels)) {
			const lv = normalizeLangLevel(v);
			// B2 is stored when pressed: the picker shows what is saved, and an unset level reads as B2 for the tutor.
			if (isLang(k) && known.includes(k) && lv) levels[k] = lv;
		}
		if (Object.keys(levels).length) next.languageLevels = levels;
		else delete next.languageLevels;
	} else if (next.languageLevels && next.languages) {
		// Languages that left the list take their level with them.
		for (const k of Object.keys(next.languageLevels) as Lang[])
			if (!next.languages.includes(k)) delete next.languageLevels[k];
	}
	// The running language is left out of its own pickers, so a list saved
	// here never names it. The list is shared with the other languages,
	// which may name it (Slovak in a Russian setup): keep it and its level.
	const own = activeLanguage().code;
	if (
		Array.isArray(goal.languages) &&
		isLang(own) &&
		cur.languages?.includes(own) &&
		next.languages &&
		!next.languages.includes(own)
	) {
		next.languages = [...next.languages, own];
		const level = cur.languageLevels?.[own];
		if (level) next.languageLevels = { ...next.languageLevels, [own]: level };
	}
	if (Array.isArray(goal.otherLanguages)) {
		next.otherLanguages = [
			...new Set(
				goal.otherLanguages
					.filter((v): v is string => typeof v === "string")
					.map((v) => v.trim().slice(0, MAX_OTHER_LANGUAGE_LENGTH))
					.filter(Boolean),
			),
		].slice(0, MAX_OTHER_LANGUAGES);
	}
	if (goal.explainIn !== undefined) {
		const known = next.languages ?? [];
		const raw = Array.isArray(goal.explainIn) ? goal.explainIn : [goal.explainIn];
		const list = [...new Set(raw.filter((l): l is Lang => isLang(l) && (l === "en" || known.includes(l))))].slice(
			0,
			MAX_EXPLAIN,
		);
		if (list.length === 0 || (list.length === 1 && list[0] === "en")) delete next.explainIn;
		else next.explainIn = list;
	}
	if (goal.translateInto !== undefined) {
		const pick = goal.translateInto;
		if (pick === "en" || !isLang(pick) || pick === own || !(next.languages ?? []).includes(pick))
			delete next.translateInto;
		else next.translateInto = pick;
	} else if (next.translateInto && !(next.languages ?? []).includes(next.translateInto)) delete next.translateInto;
	if (isPrior(goal.prior)) next.prior = goal.prior;
	if (goal.onboarded && !next.onboardedAt) next.onboardedAt = now.toISOString();
	p.goal = next;
	progressStore.write(p);
	return progressSummary(tz, now);
}

// ─── Placement: recording the check ─────────────────────────────────────────

interface PlacementResultInput {
	/** The outcome the three stages folded into (src/server/placement.ts). */
	outcome: PlacementOutcome;
	/** Every ladder item answered, for the lesson log. */
	reps: Array<RepResult & { tier: string }>;
	ms?: number;
	activeMs?: number;
	tz?: number;
	/** The Socratic stage's closing line. */
	note?: string;
	/** The vocabulary-size estimate, when the learner did the word check. */
	vocabulary?: GoalRecord["vocabulary"];
	/** Why each missed unit was missed, in the tutor's or the judge's words
	 *  (src/server/placement.ts), for the weak-spots record. */
	weakNotes?: Partial<Record<UnitId, string>>;
}

export interface PlacementResult extends PlacementOutcome {
	summary: ProgressSummary;
}

/**
 * Record a finished placement: the outcome is written into the units
 * ledger as placed evidence (every rep right = tested out; a miss = a weak
 * unit the daily plan will strengthen), the goal remembers the level and
 * the chapter to start in, and every rep goes to the lesson log like a
 * lesson's. No XP: it is a measurement. A re-check replaces the earlier
 * placement's evidence only on the tiers it asked again (`outcome.from`);
 * a unit with lessons behind it keeps its lesson evidence untouched.
 */
export function recordPlacement(input: PlacementResultInput, now = new Date()): PlacementResult {
	const p = progressStore.read();
	const { outcome } = input;
	const asked = new Set(outcome.tiers.filter((t) => !t.held).flatMap((t) => placementTier(t.id)?.units ?? []));
	for (const [id, rec] of Object.entries(p.units))
		if (rec.placed && rec.lessons === 0 && asked.has(id as UnitId)) delete p.units[id];
	let weak = p.weak ?? {};
	for (const [id, e] of Object.entries(outcome.units)) {
		// The check's word on a unit it asked about: a miss flags it, a clean
		// run clears it, whatever flagged it before.
		if (e.reps > 0 && e.correct < e.reps)
			weak = flagWeak(
				weak,
				id,
				"check",
				input.weakNotes?.[id as UnitId] ?? `${e.correct} of ${e.reps} right in the check`,
				now,
			);
		else if (e.reps > 0) weak = clearWeak(weak, id);
		const rec = p.units[id];
		if (rec && rec.lessons > 0) continue;
		p.units[id] = { lessons: 0, reps: e.reps, correct: e.correct, placed: true, lastAt: now.toISOString() };
	}
	p.weak = weak;
	const goal = { ...(p.goal ?? defaultGoal()) };
	goal.placedAt = now.toISOString();
	goal.placedLevel = outcome.level;
	goal.startChapter = outcome.startChapter;
	if (input.note) goal.placedNote = input.note;
	else delete goal.placedNote;
	if (input.vocabulary) goal.vocabulary = input.vocabulary;
	p.goal = goal;
	const day = dayOf(p, today(input.tz, now));
	addMinutes(day, "placement", sessionMs(input));
	progressStore.write(p);
	try {
		appendLessonLog({
			id: `placement_${now.getTime().toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
			at: now.toISOString(),
			day: today(input.tz, now),
			unit: "placement",
			mode: "placement",
			ms: input.ms,
			xp: 0,
			correct: input.reps.filter((r) => r.verdict !== "wrong").length,
			total: input.reps.length,
			perfect: false,
			queued: [],
			reps: input.reps.map((r) => logRep(r)),
		});
	} catch (err) {
		console.warn("[placement] could not append the lesson log:", err instanceof Error ? err.message : err);
	}
	return { ...outcome, summary: progressSummary(input.tz, now) };
}
