const STYLES = {
	day: { month: "short", day: "numeric" },
	dayAndYear: { month: "short", day: "numeric", year: "numeric" },
	dayAndTime: { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" },
	fullDay: { weekday: "long", month: "long", day: "numeric" },
	shortFullDay: { weekday: "short", month: "short", day: "numeric" },
	month: { month: "long", year: "numeric" },
	shortMonth: { month: "short", year: "numeric" },
	weekday: { weekday: "long" },
	shortWeekday: { weekday: "short" },
	time: { hour: "2-digit", minute: "2-digit", hourCycle: "h23" },
} as const satisfies Record<string, Intl.DateTimeFormatOptions>;

export type DateStyle = keyof typeof STYLES;

const CALENDAR_DAY = /^\d{4}-\d{2}-\d{2}$/;

function dateOf(when: Date | string | number): Date {
	// ECMAScript reads a bare YYYY-MM-DD as midnight UTC, which is the day before in the Americas.
	return new Date(typeof when === "string" && CALENDAR_DAY.test(when) ? `${when}T12:00:00` : when);
}

export function dateWords(when: Date | string | number, style: DateStyle = "day"): string {
	const date = dateOf(when);
	return Number.isNaN(date.getTime()) ? "" : new Intl.DateTimeFormat("en-US", STYLES[style]).format(date);
}
