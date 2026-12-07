/**
 * Placement checks on disk (2026-10-28):
 *
 *   placement/<id>.json      the whole check: every ladder item with the
 *                            learner's answer and verdict, the model's
 *                            judgements of typed misses, the Socratic turns,
 *                            the vocabulary ticks and estimate, the outcome,
 *                            and the usage (cost)
 *   placement/index.jsonl    one line per finished check
 *
 * Written whole after every step, so a crash loses one answer at most.
 */

import path from "node:path";
import { PATHS } from "../../config.ts";
import type { LessonItem, RepVerdict, UnitId } from "../core/lesson.ts";
import type { PlacementOutcome, ProbeTurn, ProbeVerdict } from "../core/onboarding.ts";
import type { LadderState } from "../core/placement-ladder.ts";
import type { StoryUsage } from "../core/reading.ts";
import type { VocabAnswer, VocabEstimate, VocabItem } from "../core/vocab-probe.ts";
import { appendJsonlText, readJsonFile, readJsonlFile, writeFileAtomic } from "./atomic-file.ts";

export interface Judgement {
	accepted: boolean;
	note: string;
	/** An earlier miss of this check that this one repeats, as the learner typed it. */
	repeat?: string;
}

export interface PlacementItemRecord {
	item: LessonItem;
	/** The ladder rung the item was asked for. A union unit (cases-mix,
	 *  verbs-mix) hands out items of its member units, so `item.unit` can
	 *  differ: the answer is scored on the rung. */
	rung: UnitId;
	at: string;
	given?: string;
	/** The verdict that counted (after the model's judgement, when asked). */
	verdict?: RepVerdict;
	/** The client's string verdict was "wrong" and the model was asked. */
	judged?: Judgement;
	ms?: number;
}

export interface PlacementSession {
	id: string;
	startedAt: string;
	endedAt?: string;
	recheck: boolean;
	from: number;
	seed: number;
	ladder: LadderState;
	items: PlacementItemRecord[];
	probe: {
		units: UnitId[];
		luck?: UnitId | null;
		turns: ProbeTurn[];
		verdicts: ProbeVerdict[];
		summary?: string;
		skipped?: boolean;
	};
	words?: {
		items: VocabItem[];
		answers?: VocabAnswer[];
		estimate?: VocabEstimate;
	};
	outcome?: PlacementOutcome;
	usage: StoryUsage;
	ms?: number;
}

interface PlacementIndexEntry {
	id: string;
	startedAt: string;
	endedAt: string;
	recheck: boolean;
	items: number;
	probeTurns: number;
	level?: string;
	startChapter?: string;
	vocabulary?: number;
	model: string;
}

const ID = /^[a-z0-9][a-z0-9_-]*$/;
const INDEX = () => path.join(PATHS.placement, "index.jsonl");

function file(id: string): string {
	if (!ID.test(id)) throw new Error(`bad placement id ${id}`);
	return path.join(PATHS.placement, `${id}.json`);
}

export const placementStore = {
	get(id: string): PlacementSession | null {
		if (!ID.test(id)) return null;
		return readJsonFile<PlacementSession | null>(
			file(id),
			(value) => value as PlacementSession,
			() => null,
		);
	},
	put(s: PlacementSession): void {
		writeFileAtomic(file(s.id), JSON.stringify(s, null, "\t"));
	},
	index(s: PlacementSession): void {
		const entry: PlacementIndexEntry = {
			id: s.id,
			startedAt: s.startedAt,
			endedAt: s.endedAt ?? new Date().toISOString(),
			recheck: s.recheck,
			items: s.items.length,
			probeTurns: s.probe.turns.length,
			level: s.outcome?.level,
			startChapter: s.outcome?.startChapter,
			...(s.words?.estimate ? { vocabulary: s.words.estimate.size } : {}),
			model: s.usage.model,
		};
		appendJsonlText(INDEX(), `${JSON.stringify(entry)}\n`);
	},
	list(): PlacementIndexEntry[] {
		return readJsonlFile<PlacementIndexEntry>(INDEX()).sort((a, b) => a.startedAt.localeCompare(b.startedAt));
	},
};
