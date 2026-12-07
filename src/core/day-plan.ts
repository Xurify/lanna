import type { PlanTask } from "./curriculum.ts";
import type { ReturnRampView } from "./return-ramp.ts";

export interface DayLanguage {
	id: string;
	english: string;
	endonym: string;
	running: boolean;
	minutes: number;
	practiced: number;
	setUp: boolean;
	tasks: PlanTask[];
	ramp?: ReturnRampView | null;
}

export interface LanguageDay {
	minutes: number;
	practiced: number;
	languages: DayLanguage[];
}

const MIN_LANGUAGE_MINUTES = 5;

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
	const ids = Object.keys(shares);
	const sum = ids.reduce((n, id) => n + (shares[id] ?? 0), 0);
	return Object.fromEntries(
		ids.map((id) => [
			id,
			Math.max(MIN_LANGUAGE_MINUTES, Math.round(sum > 0 ? (total * (shares[id] ?? 0)) / sum : total / ids.length)),
		]),
	);
}
