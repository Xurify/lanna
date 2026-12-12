import type { PlanTask } from "./curriculum.ts";

export interface DayLanguage {
	id: string;
	english: string;
	endonym: string;
	running: boolean;
	minutes: number;
	practiced: number;
	setUp: boolean;
	tasks: PlanTask[];
	goalMinutes?: number;
}

export interface LanguageDay {
	minutes: number;
	practiced: number;
	languages: DayLanguage[];
}

export const MIN_LANGUAGE_MINUTES = 5;

export function sharesFromMinutes(languages: ReadonlyArray<{ id: string; minutes: number }>): Record<string, number> {
	const total = languages.reduce((n, l) => n + l.minutes, 0);
	if (total <= 0) return Object.fromEntries(languages.map((l) => [l.id, Math.round(100 / languages.length)]));
	const raw = languages.map((l) => ({ id: l.id, exact: (l.minutes / total) * 100 }));
	const out: Record<string, number> = Object.fromEntries(raw.map((r) => [r.id, Math.floor(r.exact)]));
	let left = 100 - Object.values(out).reduce((n, v) => n + v, 0);
	for (const r of [...raw].sort((a, b) => (b.exact % 1) - (a.exact % 1))) {
		if (left <= 0) break;
		out[r.id] = (out[r.id] ?? 0) + 1;
		left -= 1;
	}
	return out;
}

export function minutesFromShares(total: number, shares: Record<string, number>): Record<string, number> {
	const entries = Object.entries(shares);
	if (!entries.length) return {};
	if (!Number.isSafeInteger(total) || total < MIN_LANGUAGE_MINUTES * entries.length)
		throw new RangeError("Allow at least five minutes per language.");
	const minutes: Record<string, number> = {};
	let available = total;
	let pool = entries.map(([id, share]) => ({ id, weight: Number.isFinite(share) ? Math.max(0, share) : 0 }));
	while (pool.length) {
		const sum = pool.reduce((n, x) => n + x.weight, 0);
		const targets = pool.map(({ id, weight }) => ({
			id,
			exact: sum > 0 ? (available * weight) / sum : available / pool.length,
		}));
		const small = targets.filter((t) => t.exact < MIN_LANGUAGE_MINUTES);
		if (small.length) {
			for (const t of small) {
				minutes[t.id] = MIN_LANGUAGE_MINUTES;
				available -= MIN_LANGUAGE_MINUTES;
			}
			pool = pool.filter((t) => !small.some((x) => x.id === t.id));
			continue;
		}
		for (const { id, exact } of targets) {
			minutes[id] = Math.floor(exact);
			available -= Math.floor(exact);
		}
		for (const { id } of targets.sort((x, y) => (y.exact % 1) - (x.exact % 1)).slice(0, available)) minutes[id]!++;
		break;
	}
	return minutes;
}
