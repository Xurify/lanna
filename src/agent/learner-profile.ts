import fs from "node:fs";
import path from "node:path";
import { activeProfile, PATHS, shownProfiles, withProfile } from "../../config.ts";
import { learnerCurriculum } from "./learner-curriculum.ts";
import { chapterHasExam, type ExamResult } from "../core/exam.ts";
import { STAGES, type ChapterGate, type UnitEvidence } from "../core/curriculum.ts";
import type { FirstTryStats } from "../core/first-try.ts";
import {
	explanationLanguages,
	LEARNER_FIELDS,
	learnerProfileText,
	measuredWeakPoints,
	withLearnerFields,
	type LearnerFields,
	type LearnerGoal,
	type StudiedLanguage,
} from "../core/onboarding.ts";
import { activeLanguage, profileLanguage } from "./profile-language.ts";
import { RECENT_DAYS } from "../core/carry-over.ts";
import { dayKey } from "../core/review.ts";
import type { MixupRecord } from "../core/mixups.ts";
import type { SpeakingIndexEntry } from "../core/speaking-trends.ts";
import type { WeakRecord } from "../core/weak-spots.ts";

interface ProgressFile {
	units?: Record<string, (UnitEvidence & FirstTryStats) | undefined>;
	goal?: LearnerGoal;
	exams?: Record<string, ExamResult[]>;
	gate?: ChapterGate;
	weak?: WeakRecord;
	mixups?: MixupRecord;
	days?: Record<string, { minutes?: number } | undefined>;
}

function recentAverage(days: ProgressFile["days"], now = new Date()): number {
	let total = 0;
	for (let i = 0; i < RECENT_DAYS; i++) total += days?.[dayKey(new Date(now.getTime() - i * 86_400_000))]?.minutes ?? 0;
	return Math.round(total / RECENT_DAYS);
}

function readProgress(): ProgressFile | null {
	try {
		return JSON.parse(fs.readFileSync(path.join(PATHS.data, "progress.json"), "utf-8")) as ProgressFile;
	} catch {
		return null;
	}
}

function withShared(goal: LearnerGoal | undefined): LearnerGoal | undefined {
	if (!goal) return goal;
	try {
		const raw = JSON.parse(fs.readFileSync(path.join(PATHS.base, "learner.json"), "utf-8")) as Record<string, unknown>;
		const fields = Object.fromEntries(
			LEARNER_FIELDS.filter((k) => raw[k] !== undefined).map((k) => [k, raw[k]]),
		) as LearnerFields;
		return withLearnerFields(goal, fields);
	} catch {
		return goal;
	}
}

function otherStudied(): StudiedLanguage[] {
	const running = activeProfile();
	return shownProfiles()
		.filter((id) => id !== running)
		.flatMap((id) => {
			const english = profileLanguage(id)?.english;
			if (!english) return [];
			return withProfile(id, (): StudiedLanguage[] => {
				const record = readProgress();
				const goal = record?.goal;
				if (!goal?.onboardedAt) return [{ english }];
				const state = learnerCurriculum({ ...record, units: record?.units ?? {}, goal }, chapterHasExam);
				const stage = STAGES.find((s) => s.id === state.chapters.find((c) => c.id === state.current)?.stage);
				return [
					{
						english,
						working: stage?.level ?? "A1",
						target: goal.level,
						...(goal.placedLevel ? { placed: goal.placedLevel } : {}),
					},
				];
			});
		});
}

export function weakestTopics(limit = 3): Array<{ title: string; accuracy: number }> {
	const record = readProgress();
	if (!record) return [];
	const units = record.units ?? {};
	const goal = withShared(record.goal);
	const state = learnerCurriculum({ ...record, units, goal });
	const tries = Object.fromEntries(Object.entries(units).map(([id, u]) => [id, u?.first]));
	return measuredWeakPoints(state, tries)
		.slice(0, limit)
		.map(({ title, accuracy }) => ({ title, accuracy }));
}

function speakingNote(): string | null {
	try {
		const lines = fs
			.readFileSync(path.join(PATHS.data, "speaking", "index.jsonl"), "utf-8")
			.split("\n")
			.filter(Boolean);
		const recent = lines.slice(-5).map((line) => JSON.parse(line) as SpeakingIndexEntry);
		const last = recent.at(-1);
		if (!last) return null;
		const share = Math.round((recent.reduce((n, r) => n + r.learnerShare, 0) / recent.length) * 100);
		const english = Math.round((recent.reduce((n, r) => n + r.englishShare, 0) / recent.length) * 100);
		const replies = recent
			.map((r) => r.medianReplyMs)
			.filter((ms): ms is number => typeof ms === "number")
			.sort((a, b) => a - b);
		const median = replies.length ? replies[Math.floor(replies.length / 2)]! : null;
		return `Speaking, from the ${recent.length} most recent live talk${recent.length === 1 ? "" : "s"}: the learner spoke ${share}% of the talk, ${english}% of their words were English${
			median == null ? "" : `, and their median reply took ${(median / 1000).toFixed(1)} seconds`
		}. The last was "${last.title}" on ${last.at.slice(0, 10)}, ${Math.round(last.sec / 60)} minutes.`;
	} catch {
		return null;
	}
}

export function learnerExplanationLanguages(): readonly string[] {
	const shared = (() => {
		try {
			return JSON.parse(fs.readFileSync(path.join(PATHS.base, "learner.json"), "utf-8")) as LearnerGoal;
		} catch {
			return null;
		}
	})();
	const goal = withShared(readProgress()?.goal) ?? shared;
	return explanationLanguages(goal);
}

export function learnerProfileSegment(): string | null {
	const record = readProgress();
	if (!record) return null;
	const units = record.units ?? {};
	const goal = withShared(record.goal);
	const hasEvidence = Object.values(units).some((u) => u && u.reps > 0);
	if (!goal?.onboardedAt && !hasEvidence) return null;
	const state = learnerCurriculum({ ...record, units, goal });
	const tries = Object.fromEntries(Object.entries(units).map(([id, u]) => [id, u?.first]));
	const text = learnerProfileText(
		activeLanguage(),
		goal,
		state,
		units,
		record.weak,
		{ dailyAverage: recentAverage(record.days), days: RECENT_DAYS },
		tries,
		record.mixups,
		otherStudied(),
	);
	const speaking = speakingNote();
	return speaking ? `${text}\n${speaking}` : text;
}
