import { isoAddDays, isoDaysBetween } from "./dated-scene.ts";

const RAMP_DAYS = 5;
export const RAMP_GAP_THRESHOLD_DAYS = 2;
const RAMP_MIN_GOAL_MINUTES = 15;

const LINEAR_FRACTIONS = [0, 0.22, 0.49, 0.76, 1] as const;

export interface ReturnRampRecord {
	reason: "return" | "start";
	startedDay: string;
	gapDays: number;
	completedDays: string[];
	dismissedDay?: string;
	extraSteps?: number;
	advancedDay?: string;
	repeatDay?: string;
}

export interface ReturnRampView {
	reason: "return" | "start";
	gapDays: number;
	day: number;
	totalDays: number;
	rungs: number[];
	todayMinutes: number;
	goalMinutes: number;
	todayDone: boolean;
	adjustment?: "repeat" | "advance" | "held";
	completedPriorDays: number;
	fullByDay: string;
	clearedCarryOver: number;
}

export function rampMinutes(goalMinutes: number): number[] | null {
	if (!Number.isFinite(goalMinutes) || goalMinutes < RAMP_MIN_GOAL_MINUTES) return null;
	const goal = Math.round(goalMinutes);
	if (goal <= 60) {
		const span = goal - 5;
		const rungs = LINEAR_FRACTIONS.map((fraction) => 5 + Math.round(span * fraction));
		rungs[0] = 5;
		rungs[RAMP_DAYS - 1] = goal;
		for (let step = 1; step < RAMP_DAYS - 1; step++) {
			const minAllowed = rungs[step - 1]! + 1;
			const maxAllowed = goal - (RAMP_DAYS - 1 - step);
			rungs[step] = Math.max(minAllowed, Math.min(maxAllowed, rungs[step]!));
		}
		return rungs;
	}
	const dayOne = goal >= 240 ? 10 : 5;
	const rungs: number[] = [dayOne, 0, 0, 0, goal];
	for (let step = 1; step < RAMP_DAYS - 1; step++) {
		const curved = dayOne * Math.pow(goal / dayOne, step / (RAMP_DAYS - 1));
		const rounded = Math.round(curved / 5) * 5;
		const minAllowed = rungs[step - 1]! + (goal >= 80 ? 5 : 1);
		const maxAllowed = goal - (RAMP_DAYS - 1 - step);
		rungs[step] = Math.max(minAllowed, Math.min(maxAllowed, rounded));
	}
	return rungs;
}

function uniqueSortedDays(days: Iterable<string>): string[] {
	return [...new Set(days)].sort();
}

export function resolveReturnRamp(input: {
	stored?: ReturnRampRecord;
	activeDays: Iterable<string>;
	today: string;
	goalMinutes: number;
	todayMinutes: number;
	todayPlanDone: boolean;
	accuracy?: number;
	clearedCarryOver: number;
}): { nextRecord: ReturnRampRecord | undefined; view: ReturnRampView | null } {
	const rungs = rampMinutes(input.goalMinutes);
	if (!rungs) return { nextRecord: undefined, view: null };
	const goalMinutes = Math.round(input.goalMinutes);
	const priorActive = uniqueSortedDays(input.activeDays).filter((day) => day < input.today);
	const lastActiveDay = priorActive.at(-1) ?? null;
	const missedDays = lastActiveDay ? Math.max(0, isoDaysBetween(lastActiveDay, input.today) - 1) : 0;

	let record = input.stored && input.stored.startedDay <= input.today ? input.stored : undefined;
	if (record?.dismissedDay && record.dismissedDay <= input.today) {
		if (lastActiveDay === null) {
			return { nextRecord: record, view: null };
		}
		const anchor = lastActiveDay > record.dismissedDay ? lastActiveDay : record.dismissedDay;
		const gapSinceDismiss = Math.max(0, isoDaysBetween(anchor, input.today) - 1);
		if (gapSinceDismiss < RAMP_GAP_THRESHOLD_DAYS) {
			return { nextRecord: record, view: null };
		}
		record = undefined;
	}

	if (lastActiveDay === null) {
		record = {
			...(record?.reason === "start" ? record : {}),
			reason: "start",
			startedDay: record?.reason === "start" ? record.startedDay : input.today,
			gapDays: 0,
			completedDays: record?.reason === "start" ? uniqueSortedDays(record.completedDays) : [],
		};
	} else if (record) {
		const priorCompleted = uniqueSortedDays(record.completedDays).filter((day) => day < input.today);
		if (priorCompleted.length >= RAMP_DAYS) {
			return { nextRecord: undefined, view: null };
		}
		const earliestPrior = priorActive[0] ?? null;
		const orphanedStart =
			record.reason === "start" &&
			priorCompleted.length === 0 &&
			earliestPrior !== null &&
			earliestPrior > record.startedDay &&
			isoDaysBetween(record.startedDay, earliestPrior) - 1 >= RAMP_GAP_THRESHOLD_DAYS;
		if (orphanedStart) {
			if (missedDays >= RAMP_GAP_THRESHOLD_DAYS) {
				record = {
					reason: "return",
					startedDay: input.today,
					gapDays: missedDays,
					completedDays: [],
				};
			} else {
				return { nextRecord: undefined, view: null };
			}
		} else {
			const anchorCandidates = [lastActiveDay, ...priorCompleted, record.startedDay].filter((day) => day < input.today);
			const latestAnchor = anchorCandidates.sort().at(-1) ?? null;
			const gapSinceAnchor = latestAnchor ? Math.max(0, isoDaysBetween(latestAnchor, input.today) - 1) : 0;
			if (gapSinceAnchor >= RAMP_GAP_THRESHOLD_DAYS) {
				record = {
					reason: "return",
					startedDay: input.today,
					gapDays: missedDays,
					completedDays: [],
				};
			} else {
				record = {
					...record,
					completedDays: uniqueSortedDays(record.completedDays),
				};
			}
		}
	} else if (missedDays >= RAMP_GAP_THRESHOLD_DAYS) {
		record = {
			reason: "return",
			startedDay: input.today,
			gapDays: missedDays,
			completedDays: [],
		};
	} else {
		return { nextRecord: undefined, view: null };
	}

	const priorCompleted = uniqueSortedDays(record.completedDays).filter((day) => day < input.today);
	const completedPriorDays = priorCompleted.length + (record.extraSteps ?? 0);
	if (completedPriorDays >= RAMP_DAYS) {
		return { nextRecord: undefined, view: null };
	}
	const day = Math.min(RAMP_DAYS, completedPriorDays + 1);
	const todayTarget = rungs[day - 1]!;
	const todayDone =
		input.todayMinutes >= todayTarget ||
		(input.todayPlanDone && record.advancedDay !== input.today) ||
		record.completedDays.includes(input.today);
	const held = record.repeatDay === input.today;
	const adjustment = held
		? "held"
		: !todayDone || record.advancedDay === input.today
			? undefined
			: input.accuracy !== undefined && input.accuracy < 0.5
				? "repeat"
				: day < RAMP_DAYS &&
					  (input.accuracy === undefined ||
							input.accuracy > 0.9 ||
							(input.todayPlanDone && input.todayMinutes < todayTarget))
					? "advance"
					: undefined;
	const completedDays = todayDone && !held ? uniqueSortedDays([...priorCompleted, input.today]) : priorCompleted;
	const nextRecord: ReturnRampRecord = {
		...record,
		reason: record.reason,
		startedDay: record.startedDay,
		gapDays: record.gapDays,
		completedDays,
	};
	return {
		nextRecord,
		view: {
			reason: nextRecord.reason,
			gapDays: nextRecord.gapDays,
			day,
			totalDays: RAMP_DAYS,
			rungs,
			todayMinutes: todayTarget,
			goalMinutes,
			todayDone,
			adjustment,
			completedPriorDays,
			fullByDay: isoAddDays(input.today, RAMP_DAYS - day),
			clearedCarryOver: input.clearedCarryOver,
		},
	};
}
