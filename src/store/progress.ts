import path from "node:path";
import { PATHS } from "../../config.ts";
import type { TimedActivity } from "../core/active-time.ts";
import type { ChapterGate } from "../core/curriculum.ts";
import { emit } from "../core/events.ts";
import type { FirstTryStats } from "../core/first-try.ts";
import type { MixupRecord } from "../core/mixups.ts";
import {
	LEARNER_FIELDS,
	learnerFieldsOf,
	withLearnerFields,
	withoutLearnerFields,
	type LearnerFields,
	type LearnerGoal,
} from "../core/onboarding.ts";
import { processWide } from "../core/process-wide.ts";
import type { WeakRecord } from "../core/weak-spots.ts";
import { readJsonCached, writeJsonAtomicCached } from "./file-cache.ts";
import { readLearnerFieldsSnapshot, writeLearnerFields } from "./learner.ts";

export interface DayRecord {
	sessionMinutes?: number;
	recall?: import("../core/target-ladder.ts").TargetLadderWarmupWord[];
	recallDone?: boolean;
	lessonAccuracy?: number;
	xp: number;
	lessons: number;
	reps: number;
	reviews: number;
	units?: Record<string, number>;
	blitz?: number;
	mixups?: number;
	personal?: number;
	talks?: number;
	stories?: number;
	tutors?: number;
	reads?: number;
	listens?: number;
	watches?: number;
	speaks?: number;
	rereads?: number;
	fasts?: number;
	writings?: number;
	exams?: number;
	sounds?: number;
	perfect?: number;
	minutes?: number;
	minutesBy?: Partial<Record<TimedActivity, number>>;
	hoursDone?: number;
	unitsDone?: number;
	words?: number;
	planned?: Array<{ id: string; title: string; done: boolean }>;
	lessonUnit?: string;
}

export type GoalRecord = LearnerGoal;

export interface UnitRecord extends FirstTryStats {
	lessons: number;
	reps: number;
	correct: number;
	bestBlitz?: number;
	lastAt?: string;
	placed?: boolean;
}

export interface ExamAttempt {
	at: string;
	score: number;
	total: number;
	passed: boolean;
	misses: string[];
	seed?: number;
}

export interface ProgressRecord {
	xp: number;
	days: Record<string, DayRecord>;
	units: Record<string, UnitRecord>;
	exams: Record<string, ExamAttempt[]>;
	gate?: ChapterGate;
	scenes?: Record<string, string>;
	recent: string[];
	bestBlitz?: number;
	goal?: GoalRecord;
	weak?: WeakRecord;
	mixups?: MixupRecord;
	stamps?: Record<string, string>;
	lessonAcks?: Array<{
		id: string;
		outcome: { xp: number; correct: number; total: number; perfect: boolean; queued: string[]; newBest?: number };
	}>;
	sessionAcks?: Array<{ id: string; outcome: unknown }>;
}

const DEFAULT_GOAL: GoalRecord = { level: "B2", minutesPerDay: 30 };

const FILE = () => path.join(PATHS.data, "progress.json");

export function emptyProgress(): ProgressRecord {
	return { xp: 0, days: {}, units: {}, exams: {}, recent: [] };
}

function parseProgress(raw: string): ProgressRecord {
	const parsed = JSON.parse(raw) as Partial<ProgressRecord>;
	return {
		...emptyProgress(),
		...parsed,
		days: parsed.days ?? {},
		units: parsed.units ?? {},
		exams: parsed.exams ?? {},
		recent: parsed.recent ?? [],
	};
}

function sharedFields(goal: GoalRecord | undefined): { fields: Readonly<LearnerFields> | null; generation: number } {
	const kept = readLearnerFieldsSnapshot();
	if (kept.fields || !goal || !LEARNER_FIELDS.some((key) => goal[key] !== undefined)) return kept;
	const fields = learnerFieldsOf(goal);
	writeLearnerFields(fields);
	return readLearnerFieldsSnapshot();
}

export function defaultGoal(): GoalRecord {
	return { ...DEFAULT_GOAL, ...(readLearnerFieldsSnapshot().fields ?? {}) };
}

interface MergedProgressCache {
	progressGeneration: number;
	learnerGeneration: number;
	record: ProgressRecord;
}

const mergedCache = processWide("store.progress.merged", () => new Map<string, MergedProgressCache>());

function readSnapshotInternal(): { record: ProgressRecord; generation: number } {
	const file = FILE();
	const rawResult = readJsonCached<ProgressRecord>(file, parseProgress, emptyProgress);
	const shared = sharedFields(rawResult.value.goal);
	const cached = mergedCache.get(file);
	if (cached && cached.progressGeneration === rawResult.generation && cached.learnerGeneration === shared.generation) {
		return { record: cached.record, generation: rawResult.generation * 100_003 + shared.generation };
	}
	const record =
		rawResult.value.goal && shared.fields
			? { ...rawResult.value, goal: withLearnerFields(rawResult.value.goal, shared.fields) }
			: rawResult.value;
	mergedCache.set(file, {
		progressGeneration: rawResult.generation,
		learnerGeneration: shared.generation,
		record,
	});
	return { record, generation: rawResult.generation * 100_003 + shared.generation };
}

export const progressStore = {
	readSnapshot(): { record: Readonly<ProgressRecord>; generation: number } {
		return readSnapshotInternal();
	},
	read(): ProgressRecord {
		return structuredClone(readSnapshotInternal().record);
	},
	write(record: ProgressRecord): void {
		const file = FILE();
		let output = record;
		if (record.goal) {
			const fields = learnerFieldsOf(record.goal);
			if (Object.keys(fields).length > 0) writeLearnerFields(fields);
			output = { ...record, goal: withoutLearnerFields(record.goal) };
		}
		const normalized: ProgressRecord = {
			...emptyProgress(),
			...output,
			days: output.days ?? {},
			units: output.units ?? {},
			exams: output.exams ?? {},
			recent: output.recent ?? [],
		};
		const serialized = JSON.stringify(normalized);
		writeJsonAtomicCached(file, serialized, structuredClone(normalized));
		mergedCache.delete(file);
		emit("reminders-changed", {});
	},
};
