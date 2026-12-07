import { allChapters, STAGES, type Cefr } from "./curriculum.ts";
import type { UnitId } from "./lesson.ts";
import { PASS_SHARE, placementTiers, type PlacementOutcome, type Prior, type TierResult } from "./onboarding.ts";

export const placementLadder = (): readonly UnitId[] => placementTiers().flatMap((t) => t.units);

export const MAX_ITEMS = 24;

export const START_BY_PRIOR: Record<Prior, number> = { none: 0, words: 1, sentences: 4, reading: 8 };

export interface UnitTally {
	hits: number;
	misses: number;
}

type RungStatus = "open" | "held" | "gap";

export function rungStatus(t: UnitTally | undefined): RungStatus {
	if (!t) return "open";
	if (t.misses >= 2) return "gap";
	if (t.hits >= 2) return "held";
	return "open";
}

export interface LadderState {
	lo: number;
	hi: number;
	cursor: number;
	asked: number;
	tally: Partial<Record<UnitId, UnitTally>>;
	phase: "bracket" | "confirm" | "done";
	from: number;
}

export function ladderStart(opts: { prior?: Prior; from?: number } = {}): LadderState {
	const from = Math.max(0, Math.min(placementTiers().length - 1, opts.from ?? 0));
	const below = placementTiers()
		.slice(0, from)
		.reduce((n, t) => n + t.units.length, 0);
	const lo = below - 1;
	const seed = START_BY_PRIOR[opts.prior ?? "none"];
	const cursor = Math.max(lo + 1, seed);
	return {
		lo,
		hi: placementLadder().length,
		cursor: Math.min(cursor, placementLadder().length - 1),
		asked: 0,
		tally: {},
		phase: "bracket",
		from,
	};
}

export function nextUnit(state: LadderState): UnitId | null {
	if (state.phase === "done") return null;
	return placementLadder()[state.cursor] ?? null;
}

export function applyAnswer(state: LadderState, unit: UnitId, hit: boolean): LadderState {
	const idx = placementLadder().indexOf(unit);
	if (idx < 0 || state.phase === "done") return state;
	const was = state.tally[unit] ?? { hits: 0, misses: 0 };
	const tally = { ...state.tally, [unit]: { hits: was.hits + (hit ? 1 : 0), misses: was.misses + (hit ? 0 : 1) } };
	const next: LadderState = { ...state, tally, asked: state.asked + 1 };
	if (next.asked >= MAX_ITEMS) return { ...next, phase: "done" };

	if (next.phase === "confirm") {
		const more = confirmRung(next);
		return more === null ? { ...next, phase: "done" } : { ...next, cursor: more };
	}

	const status = rungStatus(tally[unit]);
	if (status === "open") return next;
	if (status === "held") next.lo = Math.max(next.lo, idx);
	else next.hi = Math.min(next.hi, idx);
	if (next.hi - next.lo <= 1) {
		const more = confirmRung(next);
		return more === null ? { ...next, phase: "done" } : { ...next, phase: "confirm", cursor: more };
	}
	next.cursor = next.lo + Math.max(1, Math.floor((next.hi - next.lo) / 2));
	return next;
}

function confirmRung(state: LadderState): number | null {
	const floor = placementTiers()
		.slice(0, state.from)
		.reduce((n, t) => n + t.units.length, 0);
	for (let i = state.lo - 1; i >= Math.max(floor, state.lo - 2); i--) {
		const u = placementLadder()[i]!;
		if (!state.tally[u]) return i;
	}
	return null;
}

export function ladderOutcome(state: LadderState): PlacementOutcome {
	const tiers: TierResult[] = [];
	const units: PlacementOutcome["units"] = {};
	let offset = 0;
	let lastPassed = -1;
	let blocked = false;
	for (const [i, t] of placementTiers().entries()) {
		let reps = 0;
		let correct = 0;
		let held = 0;
		for (const [j, u] of t.units.entries()) {
			const idx = offset + j;
			const tally = state.tally[u];
			if (tally) {
				reps += tally.hits + tally.misses;
				correct += tally.hits;
				units[u] = { lessons: 0, reps: tally.hits + tally.misses, correct: tally.hits, placed: true };
			}
			const status = rungStatus(tally);
			if (status === "held" || (status === "open" && idx <= state.lo)) held++;
		}
		offset += t.units.length;
		const passed = i < state.from || held / t.units.length >= PASS_SHARE;
		if (passed && !blocked) lastPassed = i;
		if (!passed) blocked = true;
		tiers.push({
			id: t.id,
			level: t.level,
			title: t.title,
			reps,
			correct,
			passed,
			...(i < state.from ? { held: true } : {}),
		});
	}
	const startChapter =
		lastPassed >= 0
			? (allChapters()[allChapters().findIndex((c) => c.id === placementTiers()[lastPassed]!.chapters.at(-1)) + 1]
					?.id ?? allChapters().at(-1)!.id)
			: allChapters()[0]!.id;
	const level: Cefr = STAGES.find((st) => st.id === allChapters().find((c) => c.id === startChapter)!.stage)!.level;
	const testedOut = Object.entries(units)
		.filter(([, e]) => e.reps >= 2 && e.correct === e.reps)
		.map(([id]) => id as UnitId);
	const weak = Object.entries(units)
		.filter(([, e]) => e.correct < e.reps)
		.map(([id]) => id as UnitId);
	return {
		level,
		tiers,
		from: state.from,
		ceiling: lastPassed === placementTiers().length - 1,
		startChapter,
		units,
		testedOut,
		weak,
	};
}

export function ladderEdge(state: LadderState): { floor: UnitId | null; ceiling: UnitId | null } {
	return {
		floor: state.lo >= 0 ? (placementLadder()[state.lo] ?? null) : null,
		ceiling: state.hi < placementLadder().length ? (placementLadder()[state.hi] ?? null) : null,
	};
}

export function luckRung(state: LadderState): UnitId | null {
	const { floor } = ladderEdge(state);
	return floor && rungStatus(state.tally[floor]) === "held" ? floor : null;
}
