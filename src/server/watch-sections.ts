import type { PiEngine } from "../agent/models.ts";
import { runSubagent } from "../agent/subagents/pi-run.ts";
import { addMinutes } from "../core/active-time.ts";
import { repXp } from "../core/lesson.ts";
import type { StoryUsage } from "../core/reading.ts";
import { dayKey } from "../core/review.ts";
import { foreignCaptions, type VideoRecord } from "../core/watch.ts";
import { missedWatchReps } from "../core/watch-reps.ts";
import {
	parseSections,
	sectionReps,
	sectionsPrompt,
	sectionsSystem,
	SECTION_PROMPT_LINES,
	type GapResult,
	type SectionRep,
	type SectionsRecord,
} from "../core/watch-sections.ts";
import { progressStore } from "../store/progress.ts";
import { targetLadderStore } from "../store/target-ladders.ts";
import { videoStore } from "../store/videos.ts";
import { watchRepStore } from "../store/watch-reps.ts";
import { activeLanguage } from "./active-language.ts";
import { rethrowModelError } from "./model-error.ts";
import { progressSummary, type ProgressSummary } from "./lesson.ts";
import { storyEngine } from "./story-engine-sync.ts";
import { enqueueWords } from "./review.ts";
import { completeLadderRung } from "./target-ladder.ts";
import { LADDER_COVERAGE_FLOOR } from "../core/target-ladder.ts";
import { coverageKind } from "../core/watch.ts";
import { usageStep } from "./usage-step.ts";

function videoFor(id: string) {
	const video = videoStore.get(id);
	if (!video) throw new Error(`unknown video ${id}`);
	if (foreignCaptions({ lang: video.lang, trackLang: video.source.trackLang }))
		throw new Error("This video's captions are not in the language you learn, so it has no study sections.");
	return video;
}

/** The kept sections, or null when none were found yet. */
export function keptSections(id: string): SectionsRecord | null {
	return videoStore.sections(id);
}

/** Find the sections: from the kept answer, or one cheap-slot request when
 *  there is none or `force` asks for new ones. Throws when no model is set or
 *  the answer holds no usable section. */
export async function findSections(
	id: string,
	opts: { force?: boolean; engine?: PiEngine; model?: string; now?: Date } = {},
): Promise<SectionsRecord> {
	const video = videoFor(id);
	const kept = videoStore.sections(id);
	if (kept && !opts.force) return kept;
	const resolved = opts.engine ? { engine: opts.engine, model: opts.model ?? "test" } : storyEngine();
	if (!resolved) throw new Error("No model is configured. Pick one in Settings → AI models.");
	const usage: StoryUsage = { model: resolved.model, steps: [] };
	const prompt = sectionsPrompt(video, video.level);
	const { text } = await runSubagent([], {
		role: "researcher",
		engine: resolved.engine,
		systemPrompt: sectionsSystem(activeLanguage().english),
		prompt,
		maxTurns: 1,
		onUsage: (u) => usage.steps.push(usageStep(u)),
	}).catch(rethrowModelError(resolved.model));
	const sections = parseSections(text, video);
	if (!sections.length)
		throw new Error("The model found no section it could back with the video's own lines. Try again.");
	const rec: SectionsRecord = {
		videoId: id,
		level: video.level,
		createdAt: (opts.now ?? new Date()).toISOString(),
		model: resolved.model,
		sections,
		linesShown: Math.min(video.segments.length, SECTION_PROMPT_LINES),
		usage,
	};
	videoStore.putSections(rec);
	return rec;
}

export interface GapOutcome {
	xp: number;
	right: number;
	total: number;
	/** Words put into the Review deck. */
	queued: string[];
	/** Lines that will come back in Listen. */
	lines: number;
	summary: ProgressSummary;
}

/** Typed gaps of one video settled: XP per gap (a typed rep; half when
 *  accents only or helped), the day's reps and minutes, missed words to
 *  Review, missed lines to the Watch lines in Listen when `toListen`, and
 *  the target ladder's rung. Only results for `reps` count, once each. */
export function settleGapReps(
	video: VideoRecord,
	reps: readonly SectionRep[],
	input: { results: readonly GapResult[]; activeMs?: number; tz?: number },
	how: {
		toListen: boolean;
		rungDay: (existing: ReturnType<typeof targetLadderStore.get>) => number;
		rungNote: (right: number, total: number) => string;
	},
	now: Date,
): GapOutcome {
	const byId = new Map(reps.map((r) => [r.id, r]));
	const seen = new Set<string>();
	const results = input.results.filter((r) => byId.has(r.id) && !seen.has(r.id) && seen.add(r.id));
	let combo = 0;
	let xp = 0;
	for (const r of results) {
		const clean = r.verdict === "exact" && !r.assisted;
		combo = clean ? combo + 1 : 0;
		xp += repXp("type", r.verdict, combo, r.assisted);
	}
	const missed = results.filter((r) => r.verdict === "wrong" || r.assisted).map((r) => byId.get(r.id)!);
	const slugs = [...new Set(missed.map((r) => r.slug).filter((s): s is string => !!s))];
	const queued = slugs.length ? enqueueWords(slugs, now) : [];
	const day = dayKey(now, input.tz);
	const lines = how.toListen
		? watchRepStore.addNew(
				missedWatchReps(
					video,
					[...new Set(missed.map((r) => r.at))].map((i) => ({ i, got: "no" as const })),
					day,
				),
			).length
		: 0;
	const p = progressStore.read();
	const d = (p.days[day] ??= { xp: 0, lessons: 0, reps: 0, reviews: 0 });
	d.xp += xp;
	d.reps += results.length;
	if (input.activeMs !== undefined) addMinutes(d, "watch", Math.max(0, input.activeMs));
	p.xp += xp;
	progressStore.write(p);
	const right = results.filter((r) => r.verdict !== "wrong" && !r.assisted).length;
	const existingLadder = targetLadderStore.get("watch", video.id);
	const kind = coverageKind({
		lang: video.lang,
		trackLang: video.source.trackLang,
		estimated: video.coverageEstimated,
	});
	if (existingLadder || (kind !== "none" && video.coverage < LADDER_COVERAGE_FLOOR)) {
		completeLadderRung(
			{
				kind: "watch",
				targetId: video.id,
				day: how.rungDay(existingLadder),
				note: how.rungNote(right, results.length),
				missedWords: missed.map((rep) => rep.lemma).filter((lemma): lemma is string => Boolean(lemma)),
				tz: input.tz,
			},
			now,
		);
	}
	return { xp, right, total: results.length, queued, lines, summary: progressSummary(input.tz, now) };
}

/** A finished section. Only gaps of that section count. */
export function recordSection(
	input: { videoId: string; section: number; results: readonly GapResult[]; activeMs?: number; tz?: number },
	now = new Date(),
): GapOutcome {
	const video = videoFor(input.videoId);
	const kept = videoStore.sections(input.videoId);
	const section = kept?.sections[input.section];
	if (!section) throw new Error("No such section. Find the sections again.");
	// As for a watching (recordWatch): automatic captions can misspell what was said, so their lines do not come back in Listen.
	return settleGapReps(
		video,
		sectionReps(video, section),
		input,
		{
			toListen: video.source.kind !== "auto-captions",
			rungDay: () => 3,
			rungNote: (right, total) => `${right}/${total} section reps right`,
		},
		now,
	);
}
