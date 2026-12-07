import fs from "node:fs";
import path from "node:path";
import { activeProfile, PATHS } from "../../config.ts";
import { loadLexicon } from "../agent/lexicon.ts";
import type { PiEngine } from "../agent/models.ts";
import { processWide } from "../core/process-wide.ts";
import {
	FRAGMENT_PICK_MAX_SEC,
	FRAGMENT_PICK_MIN_SEC,
	FRAGMENT_SOURCE_MAX_SEC,
	type FragmentRange,
} from "../core/fragments.ts";
import { translationLanguage } from "../core/onboarding.ts";
import { activeLanguage } from "./active-language.ts";
import { type StoryQuestion, type StoryRecord, type StoryUsage } from "../core/reading.ts";
import { addMinutes, sessionMs } from "../core/active-time.ts";
import { dayKey } from "../core/review.ts";
import {
	foreignCaptions,
	isSpotifyId,
	isTikTokId,
	MAX_SEGMENTS,
	MAX_VIDEO_SEC,
	MEASURE_VERSION,
	parseVideoUrl,
	PREPARE_STAGE_LINE,
	tikTokHandleIn,
	pickPreTeach,
	segmentCues,
	videoUrl,
	watchXp,
	type PrepareStage,
	type SegmentStat,
	type VideoLibraryEntry,
	type VideoRecord,
	type WatchLogEntry,
	type WatchMode,
	type WatchState,
} from "../core/watch.ts";
import {
	parseVerdict,
	SENTENCE_MAX_CHARS,
	SENTENCE_XP,
	sentenceProblems,
	type SentenceCheckEntry,
} from "../core/watch-sentences.ts";
import { missedWatchReps } from "../core/watch-reps.ts";
import { ensureReadmes } from "../store/corpus.ts";
import { discoverStore } from "../store/discover.ts";
import { progressStore } from "../store/progress.ts";
import { storyStore } from "../store/stories.ts";
import { targetLadderStore } from "../store/target-ladders.ts";
import { videoStore } from "../store/videos.ts";
import { knownWordStore } from "../store/known-words.ts";
import { watchRepStore } from "../store/watch-reps.ts";
import { progressSummary, type ProgressSummary } from "./lesson.ts";
import { completeLadderRung } from "./target-ladder.ts";
import { LADDER_COVERAGE_FLOOR } from "../core/target-ladder.ts";
import { coverageKind } from "../core/watch.ts";
import { commonness, knownWords } from "./reading.ts";
import { hasStoryModel, loadStoryEngine } from "./story-engine.ts";
import { enqueueWords } from "./review.ts";
import { describeModelError, rethrowModelError } from "./model-error.ts";
import { failTask, finishTask, startTask, updateTask } from "./tasks.ts";
import { code, type FetchedCaptions, NoCaptionsError } from "./watch-tracks.ts";
import { canTranscribeAudioNow } from "./watch-transcribe.ts";
import { fetchCaptions } from "./watch-captions.ts";
import { ask, translateLines, renderInLanguage, questionsFor } from "./watch-translate.ts";
import { glossSegments, measureSegmentStats } from "./watch-gloss.ts";

interface PrepareOptions {
	/** Test seam: a scripted engine replaces the cheap slot's. */
	engine?: PiEngine;
	model?: string;
	/** Test seam: captions without YouTube. */
	captions?: (id: string) => Promise<FetchedCaptions>;
	/** Transcribe the audio when the video has no captions (yt-dlp + Whisper / ElevenLabs / Deepgram). */
	transcribe?: boolean;
	now?: Date;
	/** Prepare again even when the video is already in the library. */
	force?: boolean;
	/** Prepare only this stretch of the video (src/core/fragments.ts): only its
	 *  lines are translated and questioned, whatever the video's length. The
	 *  library keeps one cut of a video; a different one replaces it. */
	range?: FragmentRange;
	/** Skip the questions (no model call); tests only. */
	questions?: boolean;
	signal?: AbortSignal;
}

/** Most words one watching sends to the review deck: the app's own cap, so a long video does not flood it. */
const WATCH_WORDS_MAX = 12;

// ─── Preparing a video ──────────────────────────────────────────────────────

const stages = processWide(
	"watch.stages",
	() => new Map<string, { stage: PrepareStage; error?: string; at: number }>(),
);
const inFlight = processWide("watch.inFlight", () => new Map<string, Promise<VideoRecord>>());

/** Is the kept record the cut asked for: the whole video, or this stretch? */
function sameCut(kept: VideoRecord, range: FragmentRange | undefined): boolean {
	if (!range) return !kept.fragment;
	return (
		!!kept.fragment &&
		Math.abs(kept.fragment.startSec - range.startSec) < 1.5 &&
		Math.abs(kept.fragment.endSec - range.endSec) < 1.5
	);
}

export function prepareStage(id: string): { stage: PrepareStage; error?: string } | null {
	const s = stages.get(id);
	return s ? { stage: s.stage, ...(s.error ? { error: s.error } : {}) } : null;
}

const taskIdOf = (id: string) => `video:${id}`;

function setStage(id: string, stage: PrepareStage, error?: string) {
	stages.set(id, { stage, ...(error ? { error } : {}), at: Date.now() });
	if (stage !== "done" && stage !== "error") updateTask(taskIdOf(id), { step: PREPARE_STAGE_LINE[stage] });
	// Finished entries fade after a minute, so the library's "preparing"
	// list stays honest.
	if (stage === "done" || stage === "error")
		setTimeout(() => stages.get(id)?.stage === stage && stages.delete(id), 60_000).unref?.();
}
const readmesCheckedDirs = processWide("watch.readmesChecked", () => new Set<string>());

function ensureReadmesOnce(): void {
	const mediaDir = PATHS.media;
	if (readmesCheckedDirs.has(mediaDir) && fs.existsSync(path.join(mediaDir, "README.md"))) return;
	ensureReadmes();
	readmesCheckedDirs.add(mediaDir);
}

/** Prepare a video from a pasted link: fetch, cut, translate, gloss,
 *  question, keep. One preparation per video at a time; a second caller
 *  waits for the first. */
export function prepareVideo(url: string, opts: PrepareOptions = {}): Promise<VideoRecord> {
	const id = parseVideoUrl(url);
	if (!id)
		return Promise.reject(
			new Error(
				"That is not a YouTube, TikTok or Spotify link. Paste a youtube.com/watch, youtu.be, shorts, tiktok.com/@…/video or open.spotify.com/track link.",
			),
		);
	const range = opts.range;
	if (
		range &&
		!(
			Number.isFinite(range.startSec) &&
			Number.isFinite(range.endSec) &&
			range.startSec >= 0 &&
			range.endSec - range.startSec >= FRAGMENT_PICK_MIN_SEC &&
			range.endSec - range.startSec <= FRAGMENT_PICK_MAX_SEC
		)
	) {
		return Promise.reject(
			new Error(
				`A fragment is between ${FRAGMENT_PICK_MIN_SEC} seconds and ${FRAGMENT_PICK_MAX_SEC / 60} minutes long.`,
			),
		);
	}
	const key = range ? `${id}@${Math.round(range.startSec)}-${Math.round(range.endSec)}` : id;
	const existing = inFlight.get(key);
	if (existing) return existing;
	const job = (async () => {
		const now = opts.now ?? new Date();
		const hasStored = videoStore.listSnapshot().entries.some((entry) => entry.id === id);
		const kept = hasStored ? videoStore.get(id) : null;
		if (!opts.force && kept && sameCut(kept, range)) return kept;
		const task = startTask({
			id: taskIdOf(id),
			kind: "video",
			title:
				kept?.title ??
				(isSpotifyId(id) ? `Spotify ${id.slice(3)}` : isTikTokId(id) ? `TikTok ${id.slice(3)}` : `Video ${id}`),
			step: PREPARE_STAGE_LINE.captions,
		});
		const signal = opts.signal ? AbortSignal.any([opts.signal, task.signal]) : task.signal;
		setStage(id, "captions");
		const lexicon = loadLexicon();
		const k = knownWords(lexicon);
		const fetched = await (opts.captions
			? opts.captions(id)
			: fetchCaptions(id, {
					transcribe: opts.transcribe,
					signal,
					onStage: (s) => setStage(id, s),
					handle: tikTokHandleIn(url) ?? kept?.channel,
				}));
		if (range ? fetched.meta.durationSec > FRAGMENT_SOURCE_MAX_SEC : fetched.meta.durationSec > MAX_VIDEO_SEC)
			throw new Error(
				`This video is ${Math.round(fetched.meta.durationSec / 60)} minutes long. Pick one under ${MAX_VIDEO_SEC / 60} minutes; a session is one video.`,
			);
		signal.throwIfAborted();
		updateTask(taskIdOf(id), { title: fetched.meta.title });
		const lines = range
			? segmentCues(fetched.cues).filter((l) => l.start >= range.startSec - 0.5 && l.end <= range.endSec + 0.5)
			: segmentCues(fetched.cues).slice(0, MAX_SEGMENTS);
		if (lines.length === 0)
			throw new Error(range ? "The captions have no speech in that stretch." : "The captions are empty.");
		if (fetched.raw) {
			try {
				videoStore.putCaptions(id, fetched.source.trackLang, fetched.raw.ext, fetched.raw.text);
			} catch {
				// the raw track is a courtesy
			}
		}
		let engine = opts.engine;
		let model = opts.model;
		if (!engine) {
			const resolved = await loadStoryEngine();
			if (!resolved) throw new Error("No model is configured. Pick one in Settings → AI models.");
			engine = resolved.engine;
			model ??= resolved.model;
		}
		const usage: StoryUsage = { model: model ?? "faux:faux", steps: [] };
		setStage(id, "translating");
		const into = translationLanguage(progressStore.read().goal, code());
		let modelFailure: string | null = null;
		const keepWithoutModel = (err: unknown): null => {
			if (signal.aborted || (err instanceof Error && err.name === "AbortError")) throw err;
			modelFailure ??= describeModelError(err, model);
			return null;
		};
		const en =
			(await translateLines(
				engine,
				lines.map((l) => l.sk),
				usage,
				fetched.meta.title,
				fetched.source.trackLang,
				into,
			).catch(keepWithoutModel)) ?? lines.map(() => "");
		signal.throwIfAborted();
		const untranslated = en.filter((t) => t === "").length;
		const segments = glossSegments(lines, en, lexicon, k);
		// Foreign captions (Czech): the known-word share is measured on a Slovak rendering of the lines,
		// since Czech spellings would read as unknown words. The lines shown stay as captioned. Without a
		// usable rendering the share is left out (coverageKind "none") instead of guessed low.
		let measured = segments;
		let estimated = false;
		if (fetched.source.trackLang !== code() && !modelFailure) {
			try {
				const sk = await renderInLanguage(
					engine,
					lines.map((l) => l.sk),
					usage,
					fetched.meta.title,
					fetched.source.trackLang,
				);
				signal.throwIfAborted();
				if (sk.filter(Boolean).length >= lines.length * 0.9) {
					measured = glossSegments(
						lines.map((l, i) => ({ ...l, sk: sk[i] || l.sk })),
						en,
						lexicon,
						k,
					);
					estimated = true;
				}
			} catch (err) {
				if (err instanceof Error && err.name === "AbortError") throw err;
			}
		}
		let questions: StoryQuestion[] = [];
		if (opts.questions !== false && !modelFailure) {
			setStage(id, "questions");
			questions = (await questionsFor(engine, segments, k, fetched.meta.title, usage).catch(keepWithoutModel)) ?? [];
		}
		setStage(id, "saving");
		const rankOf = commonness(lexicon);
		const preTeach = pickPreTeach(measured, undefined, rankOf);
		const stats = measureSegmentStats(measured, activeLanguage().tag);
		const record: VideoRecord = {
			id,
			lang: code(),
			url: videoUrl(id, fetched.meta.channel),
			title: fetched.meta.title,
			...(fetched.meta.channel ? { channel: fetched.meta.channel } : {}),
			...(fetched.meta.channelId ? { channelId: fetched.meta.channelId } : {}),
			durationSec: range
				? Math.ceil(lines[lines.length - 1]!.end - lines[0]!.start)
				: fetched.meta.durationSec || Math.ceil(lines[lines.length - 1]!.end),
			...(range
				? {
						fragment: {
							startSec: lines[0]!.start,
							endSec: lines[lines.length - 1]!.end,
							ofSec: fetched.meta.durationSec || Math.ceil(fetched.cues[fetched.cues.length - 1]?.start ?? 0),
						},
					}
				: {}),
			source: fetched.source,
			level: k.level,
			createdAt: now.toISOString(),
			segments: estimated ? segments.map((s, i) => ({ ...s, rendered: measured[i]!.sk })) : segments,
			questions,
			preTeach,
			coverage: stats.coverage,
			expected: stats.expected,
			measure: MEASURE_VERSION,
			measuredAt: now.toISOString(),
			wordCount: stats.wordCount,
			unknownCount: stats.unknownCount,
			usage,
			translatedBy: untranslated === lines.length ? "none" : "model",
			...(untranslated ? { untranslated } : {}),
			...(into !== "en" && untranslated < lines.length ? { translatedInto: into } : {}),
			...(modelFailure && untranslated === lines.length ? { translationError: modelFailure } : {}),
			...(estimated ? { coverageEstimated: true } : {}),
		};
		signal.throwIfAborted();
		if (modelFailure) {
			const before = kept ?? videoStore.get(id);
			if (before) {
				if (before.translatedBy === "none") videoStore.put({ ...before, translationError: modelFailure });
				throw new Error(modelFailure);
			}
		}
		videoStore.put(record);
		ensureReadmesOnce();
		setStage(id, "done");
		finishTask(taskIdOf(id), {
			title: record.title,
			href: `/watch?id=${id}`,
			...(modelFailure
				? {
						note: `Kept for later, ${record.translatedBy === "none" ? "without a translation or questions" : "without questions"}. ${modelFailure} Then open it and choose ${record.translatedBy === "none" ? "Translate" : "Regenerate"}.`,
					}
				: {}),
		});
		return record;
	})();
	inFlight.set(key, job);
	return job
		.catch((err) => {
			const message =
				err instanceof Error && err.name === "AbortError"
					? "Stopped."
					: err instanceof Error
						? err.message
						: String(err);
			setStage(id, "error", message);
			failTask(
				taskIdOf(id),
				message,
				err instanceof NoCaptionsError && err.canTranscribe
					? { label: "Transcribe the audio", url, transcribe: true }
					: undefined,
			);
			throw err;
		})
		.finally(() => inFlight.delete(key));
}

/** Start a preparation and answer as soon as it is safely under way: a kept
 *  video, or an error from the captions step (no captions, a video in another
 *  language, no model), comes back as before; once the lines are being
 *  translated, the rest runs as the task and this answers `background`.
 *  Before, the route ignored `background` and held the request through the
 *  whole translation, so the shelf showed its own "Adding" row next to the
 *  task's row for the same video until the end. */
export async function prepareVideoInBackground(
	url: string,
	opts: PrepareOptions & { pollMs?: number } = {},
): Promise<VideoRecord | { background: true; id: string }> {
	const id = parseVideoUrl(url);
	const job = prepareVideo(url, opts);
	// A failure after the answer is on the task (failTask), not unhandled here.
	job.catch(() => undefined);
	if (!id) return job;
	let timer: ReturnType<typeof setInterval> | undefined;
	const underWay = new Promise<{ background: true; id: string }>((resolve) => {
		timer = setInterval(() => {
			const s = prepareStage(id)?.stage;
			if (s === "translating" || s === "questions" || s === "saving") resolve({ background: true, id });
		}, opts.pollMs ?? 200);
	});
	try {
		return await Promise.race([job, underWay]);
	} finally {
		clearInterval(timer);
	}
}

/** Translate a kept video's lines again, nothing else: no download, no new
 *  captions, the lines as they are. One request, plus one for questions when
 *  the video has none (the model failed on them too). Runs as the video's
 *  task; a failure is kept on the video, so its page says why. Throws at once,
 *  before any task, for an unknown video or no model. */
export function translateVideo(
	id: string,
	opts: Pick<PrepareOptions, "engine" | "model" | "questions"> = {},
): Promise<VideoRecord> {
	const kept = videoStore.get(id);
	if (!kept) throw new Error(`unknown video ${id}`);
	const existing = inFlight.get(id);
	if (existing) return existing;
	let engine = opts.engine;
	let model = opts.model;
	if (!engine && !hasStoryModel()) throw new Error("No model is configured. Pick one in Settings → AI models.");
	const job = (async () => {
		if (!engine) {
			const resolved = await loadStoryEngine();
			if (!resolved) throw new Error("No model is configured. Pick one in Settings → AI models.");
			engine = resolved.engine;
			model ??= resolved.model;
		}
		const task = startTask({
			id: taskIdOf(id),
			kind: "video",
			title: kept.title,
			step: PREPARE_STAGE_LINE.translating,
		});
		setStage(id, "translating");
		const usage: StoryUsage = { model: model ?? "faux:faux", steps: [] };
		const into = translationLanguage(progressStore.read().goal, code());
		let en: string[];
		try {
			en = await translateLines(
				engine,
				kept.segments.map((s) => s.sk),
				usage,
				kept.title,
				kept.source.trackLang,
				into,
			);
		} catch (err) {
			if (task.signal.aborted || (err instanceof Error && err.name === "AbortError")) throw err;
			const why = describeModelError(err, model);
			const now = videoStore.get(id);
			if (now) videoStore.put({ ...now, translationError: why });
			throw new Error(why);
		}
		task.signal.throwIfAborted();
		const untranslated = en.filter((t) => t === "").length;
		const lexicon = loadLexicon();
		const k = knownWords(lexicon);
		const segments = glossSegments(kept.segments, en, lexicon, k).map((s, i) =>
			kept.segments[i]!.rendered ? { ...s, rendered: kept.segments[i]!.rendered } : s,
		);
		let questions = kept.questions;
		if (!questions.length && opts.questions !== false) {
			setStage(id, "questions");
			questions = await questionsFor(engine, segments, k, kept.title, usage).catch(() => []);
		}
		task.signal.throwIfAborted();
		setStage(id, "saving");
		const { translationError: _old, untranslated: _was, translatedInto: _into, ...rest } = videoStore.get(id) ?? kept;
		const record: VideoRecord = {
			...rest,
			segments,
			questions,
			usage: { model: usage.model, steps: [...(kept.usage?.steps ?? []), ...usage.steps] },
			translatedBy: untranslated === segments.length ? "none" : "model",
			...(untranslated ? { untranslated } : {}),
			...(into !== "en" && untranslated < segments.length ? { translatedInto: into } : {}),
		};
		videoStore.put(record);
		setStage(id, "done");
		finishTask(taskIdOf(id), { title: record.title, href: `/watch?id=${id}` });
		return record;
	})();
	inFlight.set(id, job);
	return job
		.catch((err) => {
			const message =
				err instanceof Error && err.name === "AbortError"
					? "Stopped."
					: err instanceof Error
						? err.message
						: String(err);
			setStage(id, "error", message);
			failTask(taskIdOf(id), message);
			throw err;
		})
		.finally(() => inFlight.delete(id));
}

// ─── The library ────────────────────────────────────────────────────────────

/** A kept video measured by the current rule. One kept under an older rule is
 *  glossed again from its stored lines (local, no model call) and saved, so
 *  its shares match what the learner knows now. Foreign captions keep theirs:
 *  their share came from a model's rendering that is not kept. */
/** A kept video measured under an older rule, or before the learner marked
 *  words as known (E71), is glossed again from its stored lines: no model
 *  call. Foreign captions are measured on the rendering kept on each line;
 *  a foreign video kept before the rendering was kept keeps its estimate. */
export function remeasureVideo(rec: VideoRecord, now = new Date()): VideoRecord {
	const marked = knownWordStore.updatedAt();
	const stale = rec.measure !== MEASURE_VERSION || (!!marked && (!rec.measuredAt || rec.measuredAt < marked));
	if (!stale) return rec;
	const foreign = foreignCaptions({ lang: rec.lang, trackLang: rec.source.trackLang });
	if (foreign && !rec.segments.every((s) => s.rendered)) return rec;
	try {
		const lexicon = loadLexicon();
		const k = knownWords(lexicon);
		const en = rec.segments.map((s) => s.en);
		const segments = foreign ? rec.segments : glossSegments(rec.segments, en, lexicon, k);
		const measured = foreign
			? glossSegments(
					rec.segments.map((s) => ({ start: s.start, end: s.end, sk: s.rendered! })),
					en,
					lexicon,
					k,
				)
			: segments;
		const stats = measureSegmentStats(measured, activeLanguage().tag);
		const next: VideoRecord = {
			...rec,
			segments,
			coverage: stats.coverage,
			expected: stats.expected,
			wordCount: stats.wordCount,
			unknownCount: stats.unknownCount,
			preTeach: pickPreTeach(measured, undefined, commonness(lexicon)),
			measure: MEASURE_VERSION,
			measuredAt: now.toISOString(),
			...(foreign ? { coverageEstimated: true } : {}),
		};
		videoStore.put(next);
		return next;
	} catch {
		return rec;
	}
}

/** A kept video as the page should show it. */
/** The channel a kept video belongs to, for a link to it. Videos kept before the id was kept take it from the picks' check of the same video, or from a saved creator of the same name. */
function channelIdOf(
	v: { id: string; channel?: string; channelId?: string },
	scans: ReturnType<typeof discoverStore.scans>,
	creators: Array<{ id: string; name: string }>,
): string | undefined {
	return (
		v.channelId ?? scans[v.id]?.channelId ?? (v.channel ? creators.find((c) => c.name === v.channel)?.id : undefined)
	);
}

export function currentVideo(id: string): VideoRecord | null {
	const rec = videoStore.get(id);
	if (!rec) return null;
	const next = remeasureVideo(rec);
	const channelId = channelIdOf(next, discoverStore.scans(), discoverStore.creators().creators);
	return channelId ? { ...next, channelId } : next;
}

export function videoLibrary(): VideoLibraryEntry[] {
	let list = videoStore.listSnapshot().entries;
	let remeasured = false;
	for (const entry of list) {
		if (entry.measure === MEASURE_VERSION || entry.estimated) continue;
		const record = videoStore.get(entry.id);
		if (record) {
			remeasureVideo(record);
			remeasured = true;
		}
	}
	if (remeasured) list = videoStore.listSnapshot().entries;
	const watches = videoStore.watchesSnapshot().entries;
	const watchesByVideo = new Map<string, { count: number; last: WatchLogEntry }>();
	for (const watch of watches) {
		const existing = watchesByVideo.get(watch.videoId);
		if (existing) {
			existing.count += 1;
			existing.last = watch;
		} else {
			watchesByVideo.set(watch.videoId, { count: 1, last: watch });
		}
	}
	const scans = discoverStore.scansSnapshot();
	const creators = discoverStore.creators().creators;
	return list.map((video) => {
		const stats = watchesByVideo.get(video.id);
		const last = stats?.last;
		const channelId = channelIdOf(video, scans, creators);
		return {
			...video,
			...(channelId ? { channelId } : {}),
			watches: stats?.count ?? 0,
			...(last
				? {
						lastWatchedAt: last.at,
						lastScore: { correct: last.correct, total: last.total },
						...(last.mode === "step" && last.segments
							? { lastGotFirst: Math.round((last.gotFirst / last.segments) * 100) / 100 }
							: {}),
					}
				: {}),
		};
	});
}

export function watchState(tz?: number, now = new Date()): WatchState {
	const today = dayKey(now, tz);
	return {
		library: videoLibrary(),
		canPrepare: hasStoryModel(),
		translateInto: translationLanguage(progressStore.readSnapshot().record.goal, code()),
		canTranscribe: canTranscribeAudioNow(),
		preparing: [...stages.entries()]
			.filter(([, stageState]) => stageState.stage !== "done" && stageState.stage !== "error")
			.map(([id, stageState]) => ({ id, stage: stageState.stage })),
		watchedToday: videoStore.watchesSnapshot().entries.filter((watch) => watch.day === today).length,
	};
}

/** The newest video not yet watched (the daily plan's Watch task). */
export function pendingVideo(): VideoLibraryEntry | null {
	return [...videoLibrary()].reverse().find((v) => v.watches === 0) ?? null;
}

// ─── Recording a watching ───────────────────────────────────────────────────

interface WatchResultInput {
	videoId: string;
	mode: WatchMode;
	stats: SegmentStat[];
	answers: number[];
	tapped: string[];
	ms?: number;
	/** Active milliseconds since the last send (src/core/active-time.ts). */
	activeMs?: number;
	tz?: number;
}

interface WatchOutcome {
	xp: number;
	correct: number;
	total: number;
	gotFirst: number;
	gotAfter: number;
	missed: number;
	queued: string[];
	rewatch: boolean;
	summary: ProgressSummary;
}

/** A finished watching: the check is graded, the pre-taught words, the
 *  words looked up and the words of the lines not understood go to the
 *  review deck, the day gets its XP and minutes, and the watching goes to
 *  the log the milestone page reads. */
export function recordWatch(input: WatchResultInput, now = new Date()): WatchOutcome {
	const video = videoStore.get(input.videoId);
	if (!video) throw new Error(`unknown video ${input.videoId}`);
	const rewatch = videoStore.watches().some((w) => w.videoId === video.id);
	let correct = 0;
	video.questions.forEach((q, i) => {
		if (input.answers[i] === q.answer) correct++;
	});
	const total = video.questions.length;
	const stats = input.stats.filter((s) => Number.isInteger(s.i) && s.i >= 0 && s.i < video.segments.length);
	const gotFirst = stats.filter((s) => s.got === "first").length;
	const gotAfter = stats.filter((s) => s.got === "after").length;
	const missed = stats.filter((s) => s.got === "no").length;
	const xp = watchXp(video.segments.length, gotFirst, gotAfter, correct, rewatch);
	const missedWords = stats
		.filter((s) => s.got === "no")
		.flatMap((s) => video.segments[s.i]!.tokens.filter((t) => t.fresh && t.slug).map((t) => t.slug!));
	// The words the learner asked about come first, so a long video cannot crowd them out.
	const slugs = [
		...new Set([
			...input.tapped.filter((s) => /^[a-z0-9-]+$/.test(s)),
			...missedWords,
			...video.preTeach.map((w) => w.slug).filter((s): s is string => !!s),
		]),
	].slice(0, WATCH_WORDS_MAX);
	const queued = slugs.length ? enqueueWords(slugs, now) : [];
	const p = progressStore.read();
	const day = dayKey(now, input.tz);
	const d = (p.days[day] ??= { xp: 0, lessons: 0, reps: 0, reviews: 0 });
	d.watches = (d.watches ?? 0) + 1;
	d.xp += xp;
	const counted = addMinutes(d, "watch", sessionMs(input));
	p.xp += xp;
	progressStore.write(p);
	const entry: WatchLogEntry = {
		videoId: video.id,
		at: now.toISOString(),
		day,
		...(input.ms ? { ms: input.ms } : {}),
		...(input.activeMs !== undefined ? { activeMs: input.activeMs } : {}),
		minutes: Math.round(counted * 100) / 100,
		mode: input.mode,
		segments: video.segments.length,
		gotFirst,
		gotAfter,
		missed,
		replays: stats.reduce((n, s) => n + s.replays, 0),
		slowed: stats.filter((s) => s.slow).length,
		correct,
		total,
		answers: video.questions.map((_, i) => (typeof input.answers[i] === "number" ? input.answers[i]! : -1)),
		tapped: input.tapped,
		queued,
		xp,
		stats,
	};
	videoStore.appendWatch(entry);
	// The lines not understood on the first listen come back in Listen (docs/research/creator-hooks.md, proposal 7).
	try {
		// Foreign captions (Czech for Slovak) would be played in another language, and automatic ones can misspell what was said, so their lines do not come back.
		if (
			!foreignCaptions({ lang: video.lang, trackLang: video.source.trackLang }) &&
			video.source.kind !== "auto-captions"
		)
			watchRepStore.addNew(missedWatchReps(video, stats, day));
	} catch (err) {
		console.warn("[watch] could not queue the missed lines:", err instanceof Error ? err.message : err);
	}
	const existingLadder = targetLadderStore.get("watch", video.id);
	const kind = coverageKind({
		lang: video.lang,
		trackLang: video.source.trackLang,
		estimated: video.coverageEstimated,
	});
	if (existingLadder || (kind !== "none" && video.coverage < LADDER_COVERAGE_FLOOR)) {
		const rungDay = input.mode === "flow" ? 5 : 4;
		const compTotal = video.segments.length > 0 ? video.segments.length : total;
		const compRight = video.segments.length > 0 ? gotFirst : correct;
		completeLadderRung(
			{
				kind: "watch",
				targetId: video.id,
				day: rungDay,
				note:
					input.mode === "flow"
						? `${correct}/${total} questions right straight through`
						: `${gotFirst}/${video.segments.length} lines got first time`,
				comprehension: { right: compRight, total: compTotal },
				tz: input.tz,
			},
			now,
		);
	}
	return { xp, correct, total, gotFirst, gotAfter, missed, queued, rewatch, summary: progressSummary(input.tz, now) };
}

export function importVideoToRead(videoId: string, now = new Date()): StoryRecord {
	const video = currentVideo(videoId);
	if (!video) throw new Error(`unknown video ${videoId}`);
	const safeSlug = video.id
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-+|-+$/g, "");
	const storyId = `watch-${safeSlug}`;
	const existing = storyStore.get(storyId);
	if (existing) return existing;

	const sentences = video.segments.map((seg) => ({
		sk: seg.rendered ?? seg.sk,
		en: seg.en,
		tokens: seg.tokens,
	}));
	const newWords = video.preTeach.map((w) => ({
		lemma: w.lemma,
		gloss: w.gloss,
		...(w.slug ? { slug: w.slug } : {}),
	}));
	const story: StoryRecord = {
		id: storyId,
		lang: video.lang,
		series: video.channel ?? (isSpotifyId(video.id) ? "Spotify" : isTikTokId(video.id) ? "TikTok" : "Watch"),
		episode: 1,
		genre: "folk",
		title: video.title,
		recap: video.channel ? `${video.title} — ${video.channel}` : video.title,
		level: video.level,
		chapter: "watch",
		theme: isSpotifyId(video.id) ? "spotify" : "video",
		createdAt: now.toISOString(),
		sentences,
		newWords,
		questions: video.questions,
		coverage: video.coverage,
		wordCount: video.wordCount,
		drafts: 1,
		usage: video.usage,
	};
	storyStore.put(story);
	ensureReadmesOnce();
	return story;
}

// ─── The sentence step ──────────────────────────────────────────────────────

function sentenceSystem(name: string = activeLanguage().english): string {
	return `You check one ${name} sentence that a beginner wrote to use a given ${name} word. You answer with ONE JSON object and nothing else: {"ok": true, "corrected": "...", "why": "..."}.

Rules:
- ok is true when the sentence is correct, standard ${name} and uses the word in any form.
- Answer ok false only when you are sure the sentence is wrong or does not use the word. When you are unsure, answer ok true and say in "why" what to check.
- "corrected": the sentence with the smallest fix when ok is false; otherwise the sentence as written.
- "why": one plain English sentence for the learner, at most 25 words.
- Nothing outside the JSON.`;
}

interface SentenceAnswer {
	ok: boolean;
	corrected: string;
	why: string;
	/** Answered from a verdict kept before: no model call. */
	cached: boolean;
	xp: number;
}

/** A learner's sentence for one word of a video's sentence step. The
 *  program checks what it can see for certain first; the cheap slot judges
 *  the rest and every verdict is kept. The same sentence for the same word
 *  is answered from the kept verdict. XP the first time a word is accepted
 *  for a video. */
export async function checkSentence(
	input: { videoId: string; lemma: string; sentence: string; tz?: number },
	opts: { engine?: PiEngine; model?: string; now?: Date } = {},
): Promise<SentenceAnswer> {
	const video = videoStore.get(input.videoId);
	if (!video) throw new Error(`unknown video ${input.videoId}`);
	if (video.source.trackLang !== video.lang)
		throw new Error("This video's captions are not in the language you learn, so it has no sentence step.");
	const lemma = input.lemma.trim();
	const sentence = input.sentence.trim();
	const isWord =
		video.preTeach.some((w) => w.lemma === lemma) ||
		video.segments.some((s) => s.tokens.some((t) => t.lemma === lemma));
	if (!isWord) throw new Error(`"${lemma}" is not a word of this video`);
	if (!sentence || sentence.length > SENTENCE_MAX_CHARS)
		throw new Error(`Write one sentence, up to ${SENTENCE_MAX_CHARS} characters.`);
	const problems = sentenceProblems(sentence, lemma, activeProfile());
	if (problems.length) return { ok: false, corrected: sentence, why: problems[0]!, cached: false, xp: 0 };
	const earlier = videoStore.sentences().filter((s) => s.videoId === video.id && s.lemma === lemma);
	const same = earlier.find((s) => s.sentence === sentence);
	if (same) return { ok: same.ok, corrected: same.corrected, why: same.why, cached: true, xp: 0 };
	const resolved = opts.engine ? { engine: opts.engine, model: opts.model ?? "test" } : await loadStoryEngine();
	if (!resolved) throw new Error("No model is configured. Pick one in Settings → AI models.");
	const gloss =
		video.preTeach.find((w) => w.lemma === lemma)?.gloss ??
		video.segments.flatMap((s) => s.tokens).find((t) => t.lemma === lemma)?.gloss ??
		"";
	const usage: StoryUsage = { model: resolved.model, steps: [] };
	const text = await ask(
		resolved.engine,
		sentenceSystem(),
		`The word: "${lemma}" (dictionary form; meaning: ${gloss || "not given"}).\nThe sentence: ${JSON.stringify(sentence)}`,
		usage,
	).catch(rethrowModelError(resolved.model));
	const verdict = parseVerdict(text, sentence);
	if (!verdict) throw new Error("The check did not answer in the form it should. Try again.");
	const now = opts.now ?? new Date();
	const entry: SentenceCheckEntry = {
		videoId: video.id,
		lemma,
		sentence,
		ok: verdict.ok,
		corrected: verdict.corrected,
		why: verdict.why,
		model: resolved.model,
		at: now.toISOString(),
	};
	videoStore.appendSentence(entry);
	const xp = verdict.ok && !earlier.some((s) => s.ok) ? SENTENCE_XP : 0;
	if (xp) {
		const p = progressStore.read();
		const d = (p.days[dayKey(now, input.tz)] ??= { xp: 0, lessons: 0, reps: 0, reviews: 0 });
		d.xp += xp;
		p.xp += xp;
		progressStore.write(p);
	}
	return { ok: verdict.ok, corrected: verdict.corrected, why: verdict.why, cached: false, xp };
}
