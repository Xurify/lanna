import { outsideSummaryNow } from "./outside.ts";
import type { Usage } from "@earendil-works/pi-ai";
import { activeProfile } from "../../config.ts";
import { fastLower, loadLexicon, type Lexicon } from "../agent/lexicon.ts";
import { processWide } from "../core/process-wide.ts";
import type { PiEngine } from "../agent/models.ts";
import { curriculumState, GUIDED_HOURS, hoursDone, PACE_WINDOW_DAYS, type Cefr } from "../core/curriculum.ts";
import { allUnits } from "../core/lesson.ts";
import {
	creditedSpeed,
	customId,
	customMilestone,
	estimateMilestone,
	GENRES,
	creditedWords,
	MILESTONES,
	normalizeCustomText,
	parseCustomMapping,
	speedFromSamples,
	speedTrend,
	type CustomMapping,
	type LearnerFacts,
	type MilestoneDef,
	type MilestoneEstimate,
	type MilestonesReport,
	type NextWord,
	type SpeedSample,
	type TrendPoint,
} from "../core/milestones.ts";
import { datedSceneView, isIsoDate, type DatedSceneView } from "../core/dated-scene.ts";
import { grammarWord } from "../core/reading.ts";
import { isWatchItem } from "../core/watch-reps.ts";
import { dayKey, DEFAULT_REVIEW_SETTINGS, entryLemma, type LexiconEntry } from "../core/review.ts";
import { readLessonLogSnapshot } from "../store/corpus.ts";
import { milestoneStore, type CustomMilestoneRecord } from "../store/milestones.ts";
import { outsideStore } from "../store/outside.ts";
import { defaultGoal, progressStore } from "../store/progress.ts";
import { reviewStore } from "../store/review.ts";
import { knownWordStore } from "../store/known-words.ts";
import { videoStore } from "../store/videos.ts";
import { latestMeasuredVocabulary, wordCheckStore } from "../store/word-check.ts";
import { DEFAULT_DAYS_PER_WEEK } from "../core/onboarding.ts";
import { aiMissing, aiStatus, friendlyAiError } from "./ai-status.ts";
import { frequencyOrder } from "./reading.ts";
import { loadStoryEngine } from "./story-engine.ts";
import { activeLanguage } from "./active-language.ts";

// ─── What the learner knows ─────────────────────────────────────────────────

interface WordSets {
	met: Set<string>;
	solid: number;
	/** Marked known on the Words page and not met in the deck or a lesson. */
	marked: Set<string>;
	assumed: Set<string>;
	/** met ∪ marked ∪ assumed */
	known: Set<string>;
	/** Where the map has the learner now. */
	level: Cefr;
	levelProgress: number;
	/** A placement check was done at some point. */
	placed: boolean;
	/** The lemmas credited beyond the ones met: the word check's estimate
	 *  when there was one, else the band of the level completed plus the
	 *  progress through the current one. */
	credited: number;
	basis: "measured" | "level";
	measuredAt?: string;
	measuredReliable?: boolean;
}

/** New words a day the input tasks add on top of the deck's setting:
 *  Listen's stretch words and Read's deliberate new words. */
const INPUT_WORDS_PER_DAY = 5;
/** Days of history the real rates need before they are shown. */
const PACE_DAYS = PACE_WINDOW_DAYS;

const milestonesReportCache = processWide(
	"server.milestones.report",
	() => new Map<string, { stamp: string; report: MilestonesReport }>(),
);

export function wordSets(lexicon: Lexicon | null): WordSets {
	const progress = progressStore.readSnapshot().record;
	const goal = progress.goal ?? defaultGoal();
	const state = curriculumState(progress.units, goal.level, { startChapter: goal.startChapter });
	const placed = !!goal.placedAt;
	const level: Cefr = state.level;
	const measured = latestMeasuredVocabulary(goal.vocabulary);
	const credited = creditedWords(measured, level, state.levelProgress);
	const met = new Set<string>();
	let solid = 0;
	for (const card of reviewStore.readCardsSnapshot().list) {
		if (card.suspended) continue;
		met.add(card.slug);
		if ((card.memory?.stability ?? 0) >= 7 && card.reps > 0) solid += 1;
	}
	for (const unit of allUnits()) {
		if (unit.kind !== "words" || (progress.units[unit.id]?.lessons ?? 0) === 0) continue;
		for (const lemma of unit.lemmas ?? []) {
			for (const entry of lexicon?.byForm.get(fastLower(lemma, "sk-SK")) ?? []) met.add(entry.slug);
		}
	}
	const marked = new Set<string>();
	for (const slug of knownWordStore.slugSet()) {
		if (!met.has(slug)) marked.add(slug);
	}
	const assumed = new Set<string>();
	if (lexicon) {
		const order = frequencyOrder(lexicon);
		const limit = Math.min(credited, order.length);
		for (let index = 0; index < limit; index++) {
			const slug = order[index]!;
			if (!met.has(slug) && !marked.has(slug)) assumed.add(slug);
		}
	}
	const known = new Set<string>(met);
	for (const slug of marked) known.add(slug);
	for (const slug of assumed) known.add(slug);
	return {
		met,
		solid,
		marked,
		assumed,
		known,
		level,
		levelProgress: state.levelProgress,
		placed,
		credited,
		basis: measured ? "measured" : "level",
		...(measured ? { measuredAt: measured.at, measuredReliable: measured.reliable } : {}),
	};
}

function cumulativeHoursByDay(daysMap: Readonly<Record<string, { minutes?: number }>>): (day: string) => number {
	const sortedDays = Object.keys(daysMap).sort();
	const prefixMinutes = new Float64Array(sortedDays.length);
	let running = 0;
	for (let index = 0; index < sortedDays.length; index++) {
		running += daysMap[sortedDays[index]!]?.minutes ?? 0;
		prefixMinutes[index] = running;
	}
	return (day: string) => {
		let low = 0;
		let high = sortedDays.length - 1;
		let matchIndex = -1;
		while (low <= high) {
			const mid = (low + high) >>> 1;
			if (sortedDays[mid]! <= day) {
				matchIndex = mid;
				low = mid + 1;
			} else {
				high = mid - 1;
			}
		}
		return matchIndex >= 0 ? prefixMinutes[matchIndex]! / 60 : 0;
	};
}

function buildLearnerFacts(lexicon: Lexicon | null, now: Date, tz: number | undefined, sets: WordSets): LearnerFacts {
	const progress = progressStore.readSnapshot().record;
	const goal = progress.goal ?? defaultGoal();
	const state = curriculumState(progress.units, goal.level, { startChapter: goal.startChapter });
	const daysPerWeek = goal.daysPerWeek ?? DEFAULT_DAYS_PER_WEEK;

	let paceTotal = 0;
	let paceDays = 0;
	for (let offset = PACE_DAYS - 1; offset >= 0; offset--) {
		const minutes = progress.days[dayKey(new Date(now.getTime() - offset * 86_400_000), tz)]?.minutes ?? 0;
		paceTotal += minutes;
		if (minutes > 0) paceDays += 1;
	}
	let totalMinutes = 0;
	for (const dayRecord of Object.values(progress.days)) totalMinutes += dayRecord.minutes ?? 0;
	const hoursLogged = totalMinutes / 60;

	const newPerDay = reviewStore.readMetaSnapshot().meta.settings.newPerDay ?? DEFAULT_REVIEW_SETTINGS.newPerDay;
	const cards = reviewStore.readCardsSnapshot().list;
	const since = now.getTime() - PACE_DAYS * 86_400_000;
	let oldest = now.getTime();
	let minted = 0;
	for (const card of cards) {
		const createdAt = Date.parse(card.createdAt);
		if (createdAt && createdAt < oldest) oldest = createdAt;
		if (createdAt >= since) minted += 1;
	}
	const wordsPerDayReal = now.getTime() - oldest >= PACE_DAYS * 86_400_000 ? minted / PACE_DAYS : null;

	const listenLog = readLessonLogSnapshot().entries.filter((entry) => entry.mode === "listen");
	const hoursBy = cumulativeHoursByDay(progress.days);
	const samples: SpeedSample[] = [];
	const points: TrendPoint[] = [];
	const knownSentences = { total: 0, right: 0 };
	for (const entry of listenLog) {
		const own: SpeedSample[] = [];
		for (const rep of entry.reps) {
			if (rep.kind === "dictation") {
				if (rep.heardMs === undefined) continue;
				own.push({
					words: rep.words ?? rep.sentence.split(/\s+/).length,
					ms: rep.heardMs * (1 + (rep.replays ?? 0)),
					heardMs: rep.heardMs,
					replays: rep.replays,
					correct: rep.verdict !== "wrong",
					peeked: rep.peeked,
					at: entry.at,
				});
				continue;
			}
			if (rep.ms === undefined) continue;
			own.push({
				words: rep.words ?? rep.sentence.split(/\s+/).length,
				ms: rep.ms,
				heardMs: rep.heardMs,
				replays: rep.replays,
				correct: rep.verdict === "exact",
				peeked: rep.peeked,
				at: entry.at,
			});
		}
		for (const sample of own) samples.push(sample);
		const reading = speedFromSamples(own);
		if (reading && reading.samples >= 4) points.push({ hours: hoursBy(entry.day), wpm: reading.wpm, at: entry.at });
	}
	for (const entry of listenLog) {
		const queued = new Set(entry.queued);
		for (const rep of entry.reps) {
			if (queued.has(rep.slug) || isWatchItem(rep.itemId)) continue;
			knownSentences.total += 1;
			if (rep.verdict === "exact") knownSentences.right += 1;
		}
	}
	const listenReading = speedFromSamples(samples);
	const trend = speedTrend(points);

	const watches = videoStore.watchesSnapshot().entries;
	let watch: LearnerFacts["watch"] = null;
	if (watches.length) {
		let segments = 0;
		let gotFirst = 0;
		const watchSamples: SpeedSample[] = [];
		for (const watchEntry of watches) {
			segments += watchEntry.segments ?? watchEntry.stats?.length ?? 0;
			gotFirst += watchEntry.gotFirst ?? watchEntry.stats?.filter((stat) => stat.got === "first").length ?? 0;
			for (const stat of watchEntry.stats ?? []) {
				if (!stat.words || !stat.sec) continue;
				const audio = stat.sec * 1000;
				watchSamples.push({
					words: stat.words,
					ms: audio * (1 + (stat.replays ?? 0)) * (stat.got === "first" ? 1 : stat.got === "after" ? 1.5 : 3),
					heardMs: audio,
					replays: stat.replays,
					correct: stat.got === "first" || stat.got === "after",
					at: watchEntry.at ?? now.toISOString(),
				});
			}
		}
		watch = { videos: watches.length, segments, gotFirst, reading: speedFromSamples(watchSamples) };
	}

	const base: Omit<LearnerFacts, "speed"> = {
		level: sets.level,
		levelProgress: sets.levelProgress,
		placed: sets.placed,
		words: {
			basis: sets.basis,
			credited: sets.credited,
			...(sets.measuredAt ? { measuredAt: sets.measuredAt, reliable: sets.measuredReliable ?? true } : {}),
		},
		met: sets.met.size,
		solid: sets.solid,
		marked: sets.marked.size,
		assumed: sets.assumed.size,
		vocabulary: sets.known.size,
		wordsPerDayPlanned: newPerDay + INPUT_WORDS_PER_DAY,
		wordsPerDayReal,
		minutesPerDay: goal.minutesPerDay,
		daysPerWeek,
		paceMinutes: Math.round(paceTotal / PACE_DAYS),
		paceDays,
		hoursDone: hoursDone(state),
		hoursLogged: Math.round(hoursLogged * 10) / 10,
		listen: {
			sessions: listenLog.length,
			reading: listenReading,
			trend: trend ? { slope: trend.slope, points: trend.points } : null,
			knownSentences,
		},
		watch,
		outside: outsideSummaryNow(now, tz),
	};
	return { ...base, speed: creditedSpeed(base) };
}

export function learnerFacts(lexicon: Lexicon | null = loadLexicon(), now = new Date(), tz?: number): LearnerFacts {
	return buildLearnerFacts(lexicon, now, tz, wordSets(lexicon));
}

export type { MilestonesReport };

const NEXT_WORDS = 24;

function allMilestones(): MilestoneDef[] {
	const stored = milestoneStore.readSnapshot().file;
	const hidden = new Set(stored.hiddenBuiltins);
	return [
		...MILESTONES.filter((milestone) => !hidden.has(milestone.id)),
		...milestoneStore.active().map((record) => record.def),
	];
}

export function milestonesReport(now = new Date(), tz?: number): MilestonesReport {
	const profile = activeProfile();
	const today = dayKey(now, tz ?? now.getTimezoneOffset());
	const cacheKey = `${profile}|${today}|${tz ?? "local"}`;
	const stamp = [
		progressStore.readSnapshot().generation,
		reviewStore.readCardsSnapshot().generation,
		reviewStore.readMetaSnapshot().generation,
		knownWordStore.readSnapshot().generation,
		wordCheckStore.sessionsSnapshot().generation,
		readLessonLogSnapshot().generation,
		videoStore.watchesSnapshot().generation,
		milestoneStore.readSnapshot().generation,
		outsideStore.readSnapshot().generation,
	].join(":");
	const cached = milestonesReportCache.get(cacheKey);
	if (cached && cached.stamp === stamp) {
		return cached.report;
	}

	const lexicon = loadLexicon();
	const sets = wordSets(lexicon);
	const facts = buildLearnerFacts(lexicon, now, tz, sets);
	const milestones = allMilestones().map((def) => estimateMilestone(def, facts, { now }));
	const nextWords: NextWord[] = [];
	if (lexicon) {
		const order = frequencyOrder(lexicon);
		for (let index = 0; index < order.length && nextWords.length < NEXT_WORDS; index++) {
			const slug = order[index]!;
			if (sets.known.has(slug)) continue;
			const entry = lexicon.bySlug.get(slug) as LexiconEntry | undefined;
			if (
				!entry ||
				entry.cat === "Places" ||
				grammarWord(entryLemma(entry)) ||
				entryLemma(entry).charAt(0) !== fastLower(entryLemma(entry).charAt(0), "sk-SK")
			) {
				continue;
			}
			nextWords.push({ slug, lemma: entryLemma(entry), gloss: entry.en, cat: entry.cat, rank: index + 1 });
		}
	}
	const progress = progressStore.readSnapshot().record;
	const goal = progress.goal ?? defaultGoal();
	const state = curriculumState(progress.units, goal.level, { startChapter: goal.startChapter });
	const goals: MilestonesReport["goals"] = {};
	for (const chapter of state.chapters) {
		for (const unit of chapter.units) {
			if (unit.kind === "goal") {
				goals[unit.id] = {
					title: unit.title,
					done: unit.status === "done" || unit.status === "skipped",
					open: unit.status === "open" || unit.status === "started",
				};
			}
		}
	}
	const storedMilestones = milestoneStore.readSnapshot().file;
	const report: MilestonesReport = {
		facts,
		milestones,
		hiddenMilestones: [
			...MILESTONES.filter((milestone) => storedMilestones.hiddenBuiltins?.includes(milestone.id)),
			...storedMilestones.custom.filter((record) => record.removedAt).map((record) => record.def),
		],
		nextWords,
		goals,
		guidedHours: GUIDED_HOURS,
		generatedAt: now.toISOString(),
		today,
		scenes: datedSceneViews(milestones, today),
	};
	milestonesReportCache.set(cacheKey, { stamp, report });
	return report;
}

/** Each dated scene on the list, read against its estimate, by milestone id. */
export function datedSceneViews(
	estimates: readonly MilestoneEstimate[],
	today: string,
): Record<string, DatedSceneView> {
	const views: Record<string, DatedSceneView> = {};
	for (const rec of milestoneStore.active()) {
		const estimate = estimates.find((m) => m.def.id === rec.def.id);
		if (!rec.date || !isIsoDate(rec.date) || !estimate) continue;
		views[rec.def.id] = datedSceneView(
			{
				id: rec.def.id,
				title: rec.def.title,
				words: rec.def.custom ?? rec.text ?? null,
				date: rec.date,
				outcome: rec.outcome,
			},
			estimate,
			today,
		);
	}
	return views;
}

// ─── Custom milestones ──────────────────────────────────────────────────────

function customMilestoneSystem(name: string = activeLanguage().english): string {
	return `You classify a language learner's goal for a ${name} learning app. You answer with ONE JSON object and nothing else: no prose, no code fences.

The learner writes a situation they want to handle in ${name}, in their own words. Map it to the kind of language it involves and how it is delivered, so the app can estimate when they will get there from published word-coverage and listening-speed research. Fields:
- "title": the situation as a short can-do line in English, at most 8 words, starting with a verb or noun phrase ("Follow my mother-in-law's phone calls").
- "line": one sentence, at most 25 words, saying what "most of it" means here.
- "genre": the closest kind of material, one of: ${Object.keys(GENRES).join(", ")}. Everyday talk, phone calls, family, shops, friends → conversation. YouTube, podcasts, radio, TV → tv (children's cartoons → children). Cinema, series drama → film. Newspapers, news sites → news. Books → fiction. Offices, contracts, letters, official forms, lectures → formal. Music → songs.
- "coverage": how much of the words must be known: 0.9 when the learner can ask again or the stakes are low, 0.95 to follow comfortably (the usual), 0.98 for unassisted reading or listening with no help at all.
- "wpm": the speaker's words a minute: 0 when the learner sets the pace (reading, texting), 100 for slow careful speech, 130 for a calm podcast or a news reader, 150 for natural speech, 170 for fast or heated talk.
- "support": "interactive" when the learner can ask for a repeat (any live conversation), "subtitles" when text runs with the speech, "visual" when pictures or action carry meaning (video, film, being there), "none" for audio alone or plain text.
- "icon": one of monitor-play (video sites), video, headphones (podcasts, radio), newspaper, coffee, users, captions, clapperboard, radio, book-open, message-circle, briefcase, music, phone, mail, landmark, tv, mic, baby, gamepad-2, map, sparkles.
- "cefr": the CEFR listening or reading descriptor this matches, at most 15 words ("B1: can follow clearly articulated speech directed at me").`;
}

export interface CustomOptions {
	engine?: PiEngine;
	model?: string;
	now?: Date;
}

function stepOf(u: Usage) {
	return {
		inputTokens: u.input,
		outputTokens: u.output,
		cacheReadTokens: u.cacheRead,
		cacheWriteTokens: u.cacheWrite,
		cacheWrite1hTokens: u.cacheWrite1h ?? 0,
		reasoningTokens: u.reasoning,
	};
}

/** A milestone in the learner's words: mapped once by the cheap model,
 *  kept on disk; the same words again (or a removed one) cost nothing. */
export async function addCustomMilestone(
	textRaw: string,
	opts: CustomOptions = {},
): Promise<{ record: CustomMilestoneRecord; reused: boolean }> {
	const text = normalizeCustomText(textRaw);
	if (text.length < 3) throw new Error("Say what you want to be able to do, in a few words.");
	const id = customId(text);
	const existing = milestoneStore.find(id);
	if (existing) {
		milestoneStore.upsert(existing);
		return { record: { ...existing, removedAt: undefined }, reused: true };
	}
	const now = opts.now ?? new Date();
	const resolved = opts.engine ? { engine: opts.engine, model: opts.model ?? "faux:faux" } : await loadStoryEngine();
	if (!opts.engine) {
		const status = aiStatus();
		if (!status.ready) throw new Error(aiMissing(status));
	}
	if (!resolved) throw new Error(aiMissing({ ready: false, reason: "no-model" }));
	const usage = { model: resolved.model, steps: [] as ReturnType<typeof stepOf>[] };
	let answer: string;
	try {
		const { runSubagent } = await import("../agent/subagents/pi-run.ts");
		({ text: answer } = await runSubagent([], {
			role: "researcher",
			engine: resolved.engine,
			systemPrompt: customMilestoneSystem(),
			prompt: `The learner wrote: "${text}"`,
			maxTurns: 1,
			onUsage: (u) => usage.steps.push(stepOf(u)),
		}));
	} catch (err) {
		throw new Error(friendlyAiError(err));
	}
	const mapping: CustomMapping = parseCustomMapping(answer, text);
	const record: CustomMilestoneRecord = {
		def: customMilestone(text, mapping),
		text,
		mapping,
		model: resolved.model,
		usage,
		createdAt: now.toISOString(),
	};
	milestoneStore.upsert(record);
	return { record, reused: false };
}

export function removeCustomMilestone(id: string, now = new Date()): boolean {
	return milestoneStore.remove(id, now);
}

export function setMilestoneHidden(id: string, hidden: boolean, now = new Date()): boolean {
	if (MILESTONES.some((m) => m.id === id)) {
		milestoneStore.setBuiltinHidden(id, hidden);
		return true;
	}
	if (!milestoneStore.find(id)) return false;
	if (hidden) {
		milestoneStore.remove(id, now);
		return true;
	}
	return milestoneStore.restore(id);
}

/** Whether a model is configured for the custom mapping. */
export function customMilestonesAvailable(): boolean {
	return aiStatus().ready;
}
