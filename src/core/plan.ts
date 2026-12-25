import { CEFR_ORDER, GUIDED_HOURS, type Cefr } from "./curriculum.ts";
import { weeklyHours } from "./onboarding.ts";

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
