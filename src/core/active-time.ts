export type TimedActivity =
	| "lesson"
	| "blitz"
	| "review"
	| "placement"
	| "wordcheck"
	| "listen"
	| "read"
	| "watch"
	| "speak"
	| "writing"
	| "reread"
	| "fast"
	| "ear-gym";

export const TIMED_ACTIVITIES: readonly TimedActivity[] = [
	"lesson",
	"blitz",
	"review",
	"placement",
	"wordcheck",
	"listen",
	"read",
	"watch",
	"speak",
	"writing",
	"reread",
	"fast",
	"ear-gym",
];

export function isTimedActivity(v: unknown): v is TimedActivity {
	return typeof v === "string" && (TIMED_ACTIVITIES as readonly string[]).includes(v);
}

export const ACTIVITY_CAP_MIN: Record<TimedActivity, number> = {
	lesson: 60,
	blitz: 60,
	review: 5,
	placement: 20,
	wordcheck: 15,
	listen: 20,
	read: 20,
	watch: 90,
	speak: 20,
	writing: 20,
	reread: 10,
	fast: 10,
	"ear-gym": 20,
};

interface MinutesLedger {
	minutes?: number;
	minutesBy?: Partial<Record<TimedActivity, number>>;
}

export function addMinutes(day: MinutesLedger, activity: TimedActivity, ms: number | undefined): number {
	if (typeof ms !== "number" || !Number.isFinite(ms) || ms < 0) return 0;
	const minutes = Math.min(ACTIVITY_CAP_MIN[activity], ms / 60_000);
	day.minutes = (day.minutes ?? 0) + minutes;
	day.minutesBy = { ...day.minutesBy, [activity]: (day.minutesBy?.[activity] ?? 0) + minutes };
	return minutes;
}

export function sessionMs(input: { activeMs?: number; ms?: number }): number | undefined {
	if (typeof input.activeMs === "number" && Number.isFinite(input.activeMs) && input.activeMs >= 0)
		return input.activeMs;
	return typeof input.ms === "number" && Number.isFinite(input.ms) && input.ms > 0 ? input.ms : undefined;
}

export const GAP_CAP_MS = 90_000;
export const MIN_SEND_MS = 2_000;

export function practiceClock(ms: number): string {
	const seconds = Math.max(0, Math.round(ms / 1000));
	const h = Math.floor(seconds / 3600);
	const m = Math.floor((seconds % 3600) / 60);
	const s = String(seconds % 60).padStart(2, "0");
	return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
}

export const LINE_DECISION_CAP_MS = 120_000;

export function watchClockOn(s: {
	watching: boolean;
	questions: boolean;
	ready: boolean;
	playing: boolean;
	deciding: boolean;
	decideCapped: boolean;
	idle: boolean;
}): boolean {
	if (!s.watching && !s.questions) return false;
	if (s.watching && !s.ready) return false;
	if (s.playing) return true;
	if (s.watching && s.deciding && !s.decideCapped) return true;
	return !s.idle;
}

export interface ActiveClock {
	act(t?: number): void;
	engage(engaged: boolean, t?: number): void;
	read(t?: number): number;
	take(t?: number): number;
	reset(t?: number): void;
}

export function createActiveClock(
	mode: "interactive" | "passive",
	opts: { gapCapMs?: number; now?: () => number; engaged?: boolean } = {},
): ActiveClock {
	const cap = opts.gapCapMs ?? GAP_CAP_MS;
	const clock = opts.now ?? Date.now;
	let total = 0;
	let lastAt = clock();
	let since: number | null = mode === "passive" && opts.engaged !== false ? lastAt : null;

	const pending = (t: number) =>
		mode === "interactive" ? Math.min(Math.max(0, t - lastAt), cap) : since === null ? 0 : Math.max(0, t - since);

	return {
		act(t = clock()) {
			if (mode !== "interactive") return;
			total += pending(t);
			lastAt = t;
		},
		engage(engaged, t = clock()) {
			if (mode !== "passive") return;
			if (engaged && since === null) since = t;
			else if (!engaged && since !== null) {
				total += Math.max(0, t - since);
				since = null;
			}
		},
		read(t = clock()) {
			return total + pending(t);
		},
		take(t = clock()) {
			const out = total + pending(t);
			total = 0;
			lastAt = t;
			if (since !== null) since = t;
			return Math.round(out);
		},
		reset(t = clock()) {
			total = 0;
			lastAt = t;
			if (since !== null) since = t;
		},
	};
}
