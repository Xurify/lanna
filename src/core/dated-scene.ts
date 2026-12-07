export interface DatedOutcome {
	at: string;
	text: string;
}

type DatedChoice = "2w" | "1m" | "2m" | "3m" | "6m";

export const DATED_CHOICES: Array<{ id: DatedChoice; label: string }> = [
	{ id: "2w", label: "2 weeks" },
	{ id: "1m", label: "1 month" },
	{ id: "2m", label: "2 months" },
	{ id: "3m", label: "3 months" },
	{ id: "6m", label: "6 months" },
];

const CHOICE_MONTHS: Record<Exclude<DatedChoice, "2w">, number> = { "1m": 1, "2m": 2, "3m": 3, "6m": 6 };

const DATED_HORIZON_YEARS = 10;

const DAY_MS = 86_400_000;
const toMs = (iso: string) => Date.parse(`${iso}T00:00:00Z`);
const fromMs = (ms: number) => new Date(ms).toISOString().slice(0, 10);

export function isIsoDate(value: unknown): value is string {
	if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
	const ms = toMs(value);
	return Number.isFinite(ms) && fromMs(ms) === value;
}

export function isoAddDays(iso: string, days: number): string {
	return fromMs(toMs(iso) + days * DAY_MS);
}

export function isoAddMonths(iso: string, months: number): string {
	const [y, m, d] = iso.split("-").map(Number) as [number, number, number];
	const index = y * 12 + (m - 1) + months;
	const year = Math.floor(index / 12);
	const month = index - year * 12 + 1;
	const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
	return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(Math.min(d, last)).padStart(2, "0")}`;
}

export function isoAddYears(iso: string, years: number): string {
	return isoAddMonths(iso, years * 12);
}

export function isoDaysBetween(from: string, to: string): number {
	return Math.round((toMs(to) - toMs(from)) / DAY_MS);
}

export function dateForChoice(choice: DatedChoice, today: string): string {
	if (choice === "2w") return isoAddDays(today, 14);
	return isoAddMonths(today, CHOICE_MONTHS[choice]);
}

const WORDS = new Intl.DateTimeFormat("en-US", {
	weekday: "long",
	month: "long",
	day: "numeric",
	year: "numeric",
	timeZone: "UTC",
});

export function dateInWords(iso: string): string {
	return WORDS.format(new Date(toMs(iso)));
}

const days = (n: number) => `${n} day${n === 1 ? "" : "s"}`;

export function daysLeftWords(daysLeft: number): string {
	if (daysLeft > 1) return `${daysLeft} days left`;
	if (daysLeft === 1) return "1 day left";
	if (daysLeft === 0) return "today";
	if (daysLeft === -1) return "passed yesterday";
	return `passed ${days(-daysLeft)} ago`;
}

export function datedDateProblem(date: unknown, today: string): string | null {
	if (!isIsoDate(date)) return "Pick a date from the calendar.";
	if (date < today) return "Pick today or a later date.";
	if (date > isoAddYears(today, DATED_HORIZON_YEARS)) return `Pick a date within ${DATED_HORIZON_YEARS} years.`;
	return null;
}

export type DatedStatus = "on-track" | "behind" | "no-speed" | "no-pace" | "passed";

interface DatedScene {
	id: string;
	title: string;
	words?: string | null;
	date: string;
	outcome?: DatedOutcome;
}

interface DatedEstimate {
	eta: { daysPace: number | null };
	speed: { need: number; basis: "listen" | "watch" | "both" | "level" };
}

export interface DatedSceneView {
	id: string;
	title: string;
	words: string | null;
	date: string;
	dateWords: string;
	daysLeft: number;
	status: DatedStatus;
	line: string;
	reach: string | null;
	daysLater: number | null;
	outcome: DatedOutcome | null;
	outcomeDue: boolean;
}

export function datedSceneView(scene: DatedScene, estimate: DatedEstimate, today: string): DatedSceneView {
	const daysLeft = isoDaysBetween(today, scene.date);
	const base = {
		id: scene.id,
		title: scene.title,
		words: scene.words ?? null,
		date: scene.date,
		dateWords: dateInWords(scene.date),
		daysLeft,
		outcome: scene.outcome ?? null,
		reach: null,
		daysLater: null,
	};
	if (daysLeft < 0) return { ...base, status: "passed", line: "The date has passed.", outcomeDue: !scene.outcome };
	const open = { ...base, outcomeDue: false };
	if (estimate.speed.need > 0 && estimate.speed.basis === "level")
		return {
			...open,
			status: "no-speed",
			line: "Speed is not measured yet, so the app gives no date. Six timed sentences in Listen or Watch measure it.",
		};
	if (estimate.eta.daysPace === null)
		return {
			...open,
			status: "no-pace",
			line: "Your pace is not measured yet, so the app gives no date. Seven study days in the last fourteen, and two weeks in the deck, measure it.",
		};
	const reachDays = Math.max(0, Math.round(estimate.eta.daysPace));
	const reach = isoAddDays(today, reachDays);
	const reachWords = dateInWords(reach);
	if (reachDays <= daysLeft) {
		const spare = daysLeft - reachDays;
		const margin = spare > 0 ? `${days(spare)} to spare` : "just in time";
		return {
			...open,
			status: "on-track",
			reach,
			line: `At your pace of the last 14 days you reach it by ${reachWords}, ${margin}. A projection, not a promise.`,
		};
	}
	const daysLater = reachDays - daysLeft;
	return {
		...open,
		status: "behind",
		reach,
		daysLater,
		line: `Later than the date: at your pace of the last 14 days you reach it on ${reachWords}, ${days(daysLater)} after.`,
	};
}
