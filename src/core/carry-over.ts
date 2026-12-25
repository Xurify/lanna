import { isoDaysBetween } from "./dated-scene.ts";

export const STALE_PLAN_DAYS = 2;

export const RECENT_DAYS = 7;

export interface PlannedSnapshot {
	id: string;
	title: string;
	done: boolean;
}

export interface DayPlanSnapshot {
	day: string;
	tasks: PlannedSnapshot[];
}

interface DayLedger {
	reviews?: number;
	blitz?: number;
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
}

export function doneInLedger(id: string, day: DayLedger): boolean {
	switch (id) {
		case "review":
			return (day.reviews ?? 0) > 0;
		case "listen":
			return (day.listens ?? 0) > 0;
		case "read":
			return (day.reads ?? 0) > 0;
		case "watch":
			return (day.watches ?? 0) > 0;
		case "speak":
			return (day.speaks ?? 0) + (day.tutors ?? 0) > 0;
		case "exam":
			return (day.exams ?? 0) > 0;
		case "write":
			return (day.writings ?? 0) > 0;
		case "fluency":
			return (day.rereads ?? 0) + (day.fasts ?? 0) + (day.sounds ?? 0) > 0;
		case "blitz":
			return (day.blitz ?? 0) > 0;
		default:
			return false;
	}
}

interface CarriedTask {
	id: string;
	title: string;
	from: string;
}

export function missedDaysBefore(days: readonly DayPlanSnapshot[], today: string): number {
	const past = days.filter((day) => day.day < today).sort((left, right) => left.day.localeCompare(right.day));
	const latestDay = past.at(-1)?.day;
	if (!latestDay) return 0;
	return Math.max(0, isoDaysBetween(latestDay, today) - 1);
}

export function carriedTasks(
	days: readonly DayPlanSnapshot[],
	today: string,
	doneToday: ReadonlySet<string>,
	opts?: { maxMissedDays?: number },
): CarriedTask[] {
	const maxMissedDays = opts?.maxMissedDays ?? STALE_PLAN_DAYS;
	if (Number.isFinite(maxMissedDays) && missedDaysBefore(days, today) >= maxMissedDays) {
		return [];
	}
	const latest = new Map<string, CarriedTask>();
	const past = days.filter((day) => day.day < today).sort((left, right) => left.day.localeCompare(right.day));
	for (const day of past) {
		for (const task of day.tasks) {
			if (task.done) latest.delete(task.id);
			else latest.set(task.id, { id: task.id, title: task.title, from: day.day });
		}
	}
	for (const id of doneToday) latest.delete(id);
	return [...latest.values()];
}
