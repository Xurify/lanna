import { CEFR_ORDER, GUIDED_HOURS, type Cefr } from "./curriculum.ts";
import { weeklyHours } from "./onboarding.ts";
import type { LearnerFacts } from "./milestones.ts";

interface LevelDate {
	level: Cefr;
	hours: number;
	days: number | null;
	date: string | null;
}

function addDaysIso(from: Date, days: number): string {
	return new Date(from.getTime() + Math.round(days) * 86_400_000).toISOString().slice(0, 10);
}

export function levelDates(opts: {
	goal: Cefr;
	hoursDone: number;
	minutesPerDay: number;
	daysPerWeek: number;
	now: Date;
}): LevelDate[] {
	const weekly = weeklyHours(opts.minutesPerDay, opts.daysPerWeek);
	return CEFR_ORDER.slice(0, CEFR_ORDER.indexOf(opts.goal) + 1).map((level) => {
		const hours = GUIDED_HOURS[level];
		const left = Math.max(0, hours - opts.hoursDone);
		const days = left === 0 ? 0 : weekly > 0 ? (left / weekly) * 7 : null;
		return { level, hours, days, date: days === null ? null : addDaysIso(opts.now, days) };
	});
}

export function withPlan(facts: LearnerFacts, minutesPerDay: number, daysPerWeek: number): LearnerFacts {
	return { ...facts, minutesPerDay, daysPerWeek };
}

export function shiftLine(fromDays: number | null, toDays: number | null): string | null {
	if (fromDays === null || toDays === null) return null;
	const diff = toDays - fromDays;
	if (Math.abs(diff) < 7) return null;
	const a = Math.abs(diff);
	const span =
		a < 60
			? `${Math.round(a / 7)} week${Math.round(a / 7) === 1 ? "" : "s"}`
			: a < 700
				? `${Math.round(a / 30.4)} months`
				: `${Math.round((a / 365.25) * 2) / 2} years`;
	return `${span} ${diff < 0 ? "sooner" : "later"} than your saved plan`;
}
