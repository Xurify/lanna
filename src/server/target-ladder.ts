import { loadLexicon } from "../agent/lexicon.ts";
import { dayKey, entryLemma } from "../core/review.ts";
import { SPEAK_SCENES } from "../core/speak.ts";
import { scriptFor } from "../core/speak-script.ts";
import {
	buildSpeakLadderView,
	sampleScore,
	buildWatchLadderView,
	LADDER_COVERAGE_FLOOR,
	matchSpeakSceneForDated,
	type TargetLadderKind,
	type TargetLadderRecord,
	type TargetLadderView,
	type TargetLadderWarmupWord,
} from "../core/target-ladder.ts";
import { coverageKind, type VideoRecord } from "../core/watch.ts";
import { milestoneStore } from "../store/milestones.ts";
import { defaultGoal, progressStore } from "../store/progress.ts";
import { targetLadderKey, targetLadderStore } from "../store/target-ladders.ts";
import { videoStore } from "../store/videos.ts";
import { activeLanguage } from "./active-language.ts";
import { knownWords } from "./reading.ts";

function liveWatchCoverage(video: VideoRecord): { coverage: number; unknownCount: number } {
	const lexicon = loadLexicon();
	const known = knownWords(lexicon);
	const words = video.segments.flatMap((segment) => segment.tokens.filter((token) => token.word));
	if (words.length === 0) return { coverage: video.coverage, unknownCount: video.unknownCount };
	const unknownSlugs = new Set<string>();
	let knownCount = 0;
	for (const token of words) {
		const isOriginallyUnknown = Boolean(token.fresh || token.assumed);
		const nowMet = Boolean(token.slug && known.met.has(token.slug));
		if (!isOriginallyUnknown || nowMet) {
			knownCount++;
		} else {
			unknownSlugs.add(token.slug ?? token.text.toLocaleLowerCase(activeLanguage().tag));
		}
	}
	return {
		coverage: Math.round((knownCount / words.length) * 1000) / 1000,
		unknownCount: unknownSlugs.size,
	};
}

function watchWarmupWords(
	video: VideoRecord,
	activeDay: number,
	record?: TargetLadderRecord,
): TargetLadderWarmupWord[] {
	const baseWords: TargetLadderWarmupWord[] = video.preTeach.slice(0, 6).map((word) => ({
		text: word.lemma,
		lemma: word.lemma,
		gloss: word.gloss,
		example: word.example,
		...(word.slug ? { slug: word.slug } : {}),
	}));
	if (activeDay <= 1 || !record) return baseWords;
	const priorMisses = record.completedDays[activeDay - 1]?.missedWords ?? [];
	if (priorMisses.length === 0) return activeDay === 2 ? baseWords : [];
	const lexicon = loadLexicon();
	const tag = activeLanguage().tag;
	const out: TargetLadderWarmupWord[] = [];
	for (const miss of priorMisses) {
		const fromPreTeach = baseWords.find(
			(word) => word.lemma.toLocaleLowerCase(tag) === miss.toLocaleLowerCase(tag) || word.slug === miss,
		);
		if (fromPreTeach) {
			out.push(fromPreTeach);
			continue;
		}
		const entry = lexicon?.bySlug.get(miss) ?? lexicon?.byForm.get(miss.toLocaleLowerCase(tag))?.[0];
		if (entry) {
			const lemma = entryLemma(entry);
			out.push({
				text: lemma,
				lemma,
				gloss: entry.en,
				slug: entry.slug,
			});
		}
	}
	return out.slice(0, 6);
}

export function watchTargetLadder(videoId: string, _tz?: number, _now = new Date()): TargetLadderView | null {
	const video = videoStore.get(videoId);
	if (!video) return null;
	const record = targetLadderStore.get("watch", videoId);
	if (record?.dismissedAt) return null;
	const kind = coverageKind({
		lang: video.lang,
		trackLang: video.source.trackLang,
		estimated: video.coverageEstimated,
	});
	if (!record && (kind === "none" || video.coverage >= LADDER_COVERAGE_FLOOR)) return null;
	const goalMinutes = (progressStore.read().goal ?? defaultGoal()).minutesPerDay;
	const live = liveWatchCoverage(video);
	const initialView = buildWatchLadderView({
		video,
		record,
		currentCoverage: live.coverage,
		remainingUnknownCount: live.unknownCount,
		goalMinutes,
	});
	const warmupWords = watchWarmupWords(video, initialView.activeDay, record);
	return buildWatchLadderView({
		video,
		record,
		currentCoverage: live.coverage,
		remainingUnknownCount: live.unknownCount,
		goalMinutes,
		warmupWords,
	});
}

function speakWarmupWords(sceneId: string): TargetLadderWarmupWord[] {
	const script = scriptFor(sceneId, activeLanguage().id);
	if (!script) return [];
	const lexicon = loadLexicon();
	const tag = activeLanguage().tag;
	const words: TargetLadderWarmupWord[] = [];
	const seen = new Set<string>();
	for (const turn of script.turns.slice(0, 4)) {
		const correct = turn.options.find((option) => option.correct);
		for (const lemma of correct?.lemmas ?? []) {
			const key = lemma.toLocaleLowerCase(tag);
			if (seen.has(key)) continue;
			const entry = lexicon?.byForm.get(key)?.[0];
			if (!entry) continue;
			seen.add(key);
			words.push({
				text: entryLemma(entry),
				lemma: entryLemma(entry),
				gloss: entry.en,
				slug: entry.slug,
			});
			if (words.length >= 4) return words;
		}
	}
	return words;
}

export function speakTargetLadder(milestoneId: string, _tz?: number, _now = new Date()): TargetLadderView | null {
	const milestone = milestoneStore.active().find((item) => item.def.id === milestoneId && item.date && !item.outcome);
	if (!milestone) return null;
	const record = targetLadderStore.get("speak", milestoneId);
	if (record?.dismissedAt) return null;
	const goalMinutes = (progressStore.read().goal ?? defaultGoal()).minutesPerDay;
	const languageId = activeLanguage().id;
	const scriptedScenes = new Set(
		SPEAK_SCENES.filter((scene) => Boolean(scriptFor(scene.id, languageId))).map((s) => s.id),
	);
	const matched = matchSpeakSceneForDated(milestone.def.title, milestone.text);
	const warmupWords = speakWarmupWords(matched);
	return buildSpeakLadderView({
		milestone: {
			id: milestone.def.id,
			title: milestone.def.title,
			words: milestone.text,
			date: milestone.date,
		},
		record,
		goalMinutes,
		scriptedScenes,
		warmupWords,
	});
}

export function upcomingSpeakTargetLadder(tz?: number, now = new Date()): TargetLadderView | null {
	const today = dayKey(now, tz);
	const upcoming = milestoneStore
		.active()
		.filter((item) => Boolean(item.date && item.date >= today && !item.outcome))
		.sort((left, right) => left.date!.localeCompare(right.date!));
	const first = upcoming[0];
	if (!first) return null;
	return speakTargetLadder(first.def.id, tz, now);
}

export function completeLadderRung(
	input: {
		kind: TargetLadderKind;
		targetId: string;
		day: number;
		note?: string;
		skipped?: boolean;
		sampleKey?: string;
		missedWords?: string[];
		comprehension?: { right: number; total: number };
		tz?: number;
	},
	now = new Date(),
): TargetLadderView | null {
	const day = input.day;
	if (!Number.isInteger(day) || day < 1 || day > 5) return null;
	let record = targetLadderStore.get(input.kind, input.targetId);
	if (record?.dismissedAt) return null;
	if (
		record?.completedDays[day] ||
		Array.from({ length: day - 1 }, (_, i) => i + 1).some((prior) => !record?.completedDays[prior])
	)
		return input.kind === "watch"
			? watchTargetLadder(input.targetId, input.tz, now)
			: speakTargetLadder(input.targetId, input.tz, now);
	if (!record) {
		if (input.kind === "watch") {
			const video = videoStore.get(input.targetId);
			if (!video) return null;
			const baseline = liveWatchCoverage(video);
			record = {
				id: targetLadderKey("watch", input.targetId),
				kind: "watch",
				targetId: input.targetId,
				title: video.title,
				createdAt: now.toISOString(),
				baselineCoverage: baseline.coverage,
				baselineUnknownCount: baseline.unknownCount,
				completedDays: {},
			};
		} else {
			const milestone = milestoneStore.active().find((item) => item.def.id === input.targetId);
			if (!milestone) return null;
			record = {
				id: targetLadderKey("speak", input.targetId),
				kind: "speak",
				targetId: input.targetId,
				title: milestone.text || milestone.def.title,
				createdAt: now.toISOString(),
				completedDays: {},
			};
		}
	}
	const cleanMisses = input.missedWords?.filter((word) => word.trim().length > 0);
	record = structuredClone(record);
	record.completedDays[day] = {
		...(input.skipped ? { skipped: true } : {}),
		...(input.sampleKey ? { sampleKey: input.sampleKey } : {}),
		at: now.toISOString(),
		day: dayKey(now, input.tz),
		...(input.note ? { note: input.note } : {}),
		...(cleanMisses && cleanMisses.length > 0 ? { missedWords: [...new Set(cleanMisses)] } : {}),
		...(input.comprehension ? { comprehension: input.comprehension } : {}),
	};
	targetLadderStore.put(record);
	return input.kind === "watch"
		? watchTargetLadder(input.targetId, input.tz, now)
		: speakTargetLadder(input.targetId, input.tz, now);
}

export function recordListeningBaseline(targetId: string, sample: unknown, tz?: number) {
	const video = videoStore.get(targetId);
	const score = video && sampleScore(video, sample);
	if (!score || !watchTargetLadder(targetId, tz)) return null;
	return completeLadderRung({
		kind: "watch",
		day: 1,
		targetId,
		tz,
		...score,
		note: score.comprehension.right + "/" + score.comprehension.total + " understood on first listen",
	});
}
export function dismissTargetLadder(kind: TargetLadderKind, targetId: string, now = new Date()): void {
	const existing = targetLadderStore.get(kind, targetId);
	const record: TargetLadderRecord = existing ?? {
		id: targetLadderKey(kind, targetId),
		kind,
		targetId,
		title: targetId,
		createdAt: now.toISOString(),
		completedDays: {},
	};
	record.dismissedAt = now.toISOString();
	targetLadderStore.put(record);
}

export function resetTargetLadder(kind: TargetLadderKind, targetId: string): void {
	targetLadderStore.remove(kind, targetId);
}
