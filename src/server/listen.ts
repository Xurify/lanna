import { loadLexicon } from "../agent/lexicon.ts";
import {
	almostCount,
	judgeTyped,
	listenXp,
	pickListen,
	sessionCoverage,
	understood,
	type ListenAnswer,
	type ListenItem,
	type ListenPlan,
	type ListenVerdict,
} from "../core/listen.ts";
import { addMinutes, sessionMs } from "../core/active-time.ts";
import { rng } from "../core/lesson.ts";
import { dayKey } from "../core/review.ts";
import {
	dueWatchReps,
	isWatchItem,
	scheduleWatchRep,
	watchListenItem,
	watchRepOfItem,
	WATCH_REP_PER_SESSION,
	type WatchRep,
} from "../core/watch-reps.ts";
import { appendLessonLog } from "../store/corpus.ts";
import { progressStore } from "../store/progress.ts";
import { watchRepStore } from "../store/watch-reps.ts";
import { progressSummary, type ProgressSummary } from "./lesson.ts";
import { knownWords, resolveWord, STORY_NAMES } from "./reading.ts";
import { enqueueWords } from "./review.ts";
import { refreshSnapshotIfStale } from "./mistakes-snapshot.ts";

const RECENT_CAP = 240;

export function listenFor(seed = Date.now(), now = new Date(), tz?: number, opts?: { count?: number }): ListenPlan {
	const count = opts?.count !== undefined ? Math.max(3, Math.min(20, Math.round(opts.count))) : undefined;
	const watchLimit = count !== undefined && count < 6 ? 1 : WATCH_REP_PER_SESSION;
	const watch = dueWatchReps(watchRepStore.active(), dayKey(now, tz), watchLimit).map(watchListenItem);
	const lexicon = loadLexicon();
	if (!lexicon) return { items: watch, known: 0, coverage: 1 };
	const k = knownWords(lexicon);
	const progress = progressStore.read();
	const items = pickListen(
		lexicon.entries,
		{
			resolve: (form) => resolveWord(lexicon, form, k.known),
			known: k.known,
			names: STORY_NAMES,
		},
		{ seed, recent: new Set(progress.recent), ...(count !== undefined ? { count } : {}) },
	);
	const merged = mixIn(items, watch, seed);
	const finalItems = count !== undefined ? merged.slice(0, count) : merged;
	return {
		items: finalItems,
		known: k.known.size,
		coverage: Math.round(sessionCoverage(items) * 1000) / 1000,
	};
}

function mixIn(items: readonly ListenItem[], extra: readonly ListenItem[], seed: number): ListenItem[] {
	const rand = rng(seed + 1);
	const out = [...items];
	for (const item of extra) out.splice(Math.floor(rand() * (out.length + 1)), 0, item);
	return out;
}

export interface ListenRep {
	itemId: string;
	slug: string;
	lemma: string;
	gloss: string;
	sentence: string;
	translation: string;
	given: string;
	verdict: ListenVerdict;
	answer?: ListenAnswer;
	options?: string[];
	stretch: string[];
	ms?: number;
	heardMs?: number;
	replays?: number;
	peeked?: boolean;
	words?: number;
	stretchText?: string[];
}

interface ListenResultInput {
	reps: ListenRep[];
	ms?: number;
	activeMs?: number;
	tz?: number;
}

interface ListenOutcome {
	xp: number;
	correct: number;
	almost: number;
	total: number;
	queued: string[];
	summary: ProgressSummary;
}

export function recordListen(input: ListenResultInput, now = new Date()): ListenOutcome {
	const p = progressStore.read();
	const key = dayKey(now, input.tz);
	const day = (p.days[key] ??= { xp: 0, lessons: 0, reps: 0, reviews: 0 });
	const watchLines = new Map(watchRepStore.read().lines.map((l) => [l.id, l]));
	const served = new Set<string>();
	const reps: ListenRep[] = [];
	for (const r of input.reps) {
		if (!isWatchItem(r.itemId)) {
			reps.push(r.answer === "type" ? { ...r, verdict: judgeTyped(r.given, r.sentence) } : r);
			continue;
		}
		const line = watchLines.get(watchRepOfItem(r.itemId));
		if (!line || served.has(line.id)) continue;
		served.add(line.id);
		const verdict = r.answer === "type" ? judgeTyped(r.given, line.text) : "wrong";
		reps.push({
			...r,
			sentence: line.text,
			translation: line.en ?? "",
			slug: "",
			lemma: "",
			gloss: "",
			verdict,
			stretch: [],
			stretchText: [],
		});
	}
	const moved = reps.flatMap((r): WatchRep[] => {
		const line = isWatchItem(r.itemId) ? watchLines.get(watchRepOfItem(r.itemId)) : undefined;
		return line && !line.retiredAt && line.due <= key
			? [scheduleWatchRep(line, r, { day: key, at: now.toISOString() })]
			: [];
	});
	if (moved.length) watchRepStore.replace(moved);
	const total = reps.length;
	const correct = understood(reps);
	const almost = almostCount(reps);
	const xp = listenXp(correct, total, almost);
	day.listens = (day.listens ?? 0) + 1;
	day.reps += total;
	day.xp += xp;
	addMinutes(day, "listen", sessionMs(input));
	p.xp += xp;
	p.recent = [...p.recent, ...reps.map((r) => r.itemId)].slice(-RECENT_CAP);
	progressStore.write(p);
	const lexicon = loadLexicon();
	const lexical = reps.filter((r) => !isWatchItem(r.itemId));
	const slugs = [
		...new Set([
			...lexical.flatMap((r) => r.stretch),
			...lexical.filter((r) => r.verdict === "wrong").map((r) => r.slug),
		]),
	].filter((s) => lexicon?.bySlug.has(s) === true);
	const queued = slugs.length ? enqueueWords(slugs, now) : [];
	try {
		appendLessonLog({
			id: `listen_${now.getTime().toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
			at: now.toISOString(),
			day: key,
			unit: "listen",
			mode: "listen",
			ms: input.ms,
			xp,
			correct,
			total,
			perfect: total > 0 && correct === total,
			queued,
			reps: reps.map((r) => ({
				itemId: r.itemId,
				kind: r.answer === "type" ? "dictation" : "meaning",
				unit: "listen",
				slug: r.slug,
				lemma: r.lemma,
				gloss: r.gloss,
				sentence: r.sentence,
				translation: r.translation,
				answer: r.answer === "type" ? r.sentence : r.translation,
				given: r.given,
				verdict: r.verdict,
				assisted: false,
				...(r.answer !== "type" && r.options ? { options: r.options } : {}),
				...(r.ms !== undefined ? { ms: r.ms } : {}),
				...(r.heardMs !== undefined ? { heardMs: r.heardMs } : {}),
				...(r.replays !== undefined ? { replays: r.replays } : {}),
				...(r.peeked !== undefined ? { peeked: r.peeked } : {}),
				...(r.words !== undefined ? { words: r.words } : {}),
				...(r.stretchText !== undefined ? { stretch: r.stretchText } : {}),
			})),
		});
	} catch (err) {
		console.warn("[listen] could not append the lesson log:", err instanceof Error ? err.message : err);
	}
	refreshSnapshotIfStale(now);
	return { xp, correct, almost, total, queued, summary: progressSummary(input.tz, now) };
}
