import type { DailyPlan, StampState, UnitId } from "@/src/core";
import { adoptFormerStorage } from "@/components/former-storage";

export interface Recorded {
	queued: string[];
	newBest?: number;
	newStamps?: StampState[];
	summary: {
		plan?: DailyPlan;
		recallTomorrow?: number;
		streak: { days: number; activeToday: boolean };
		todayXp: number;
		dailyGoal: number;
		next: UnitId;
		bestBlitz: number;
		units: Array<{ id: UnitId; title: string; lessons: number; done: boolean; accuracy: number | null }>;
	};
}

interface Pending {
	id: string;
	lang: string;
	at: string;
	body: Record<string, unknown>;
	refused?: number;
}

const KEY = "lanna-outbox";

function storage(): Storage | null {
	try {
		return typeof localStorage === "undefined" ? null : localStorage;
	} catch {
		return null;
	}
}

function read(): Pending[] {
	adoptFormerStorage(storage());
	try {
		const list = JSON.parse(storage()?.getItem(KEY) ?? "[]") as unknown;
		return Array.isArray(list) ? (list as Pending[]) : [];
	} catch {
		return [];
	}
}

function write(list: Pending[]): void {
	try {
		storage()?.setItem(KEY, JSON.stringify(list));
	} catch {}
}

function newId(): string {
	return globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

export function enqueueLesson(lang: string, body: Record<string, unknown>): Pending {
	const entry: Pending = { id: newId(), lang, at: new Date().toISOString(), body };
	write([...read(), entry]);
	return entry;
}

type Settle = (recorded: Recorded | null) => void;
const waiters = new Map<string, Set<Settle>>();

export function onSettled(id: string, settle: Settle): () => void {
	const set = waiters.get(id) ?? new Set<Settle>();
	set.add(settle);
	waiters.set(id, set);
	return () => {
		set.delete(settle);
	};
}

function settle(id: string, recorded: Recorded | null): void {
	const set = waiters.get(id);
	if (recorded) waiters.delete(id);
	for (const s of [...(set ?? [])]) s(recorded);
}

let running: Promise<void> | null = null;
let failures = 0;
let retry: ReturnType<typeof setTimeout> | undefined;

function settleWaiting(lang: string): void {
	for (const p of read()) if (p.lang === lang) settle(p.id, null);
}

function retryLater(lang: string): void {
	failures++;
	const delay = Math.min(60_000, 2_000 * 2 ** (failures - 1));
	clearTimeout(retry);
	retry = setTimeout(() => {
		retry = undefined;
		void flushOutbox(lang);
	}, delay);
}

async function drain(lang: string): Promise<void> {
	const refusedNow = new Set<string>();
	for (;;) {
		const next = read().find((p) => p.lang === lang && !refusedNow.has(p.id));
		if (!next) {
			failures = 0;
			return;
		}
		let res: Response | null = null;
		try {
			res = await fetch("/api/lesson", {
				method: "POST",
				headers: { "content-type": "application/json" },
				body: JSON.stringify({ ...next.body, clientId: next.id }),
				signal: AbortSignal.timeout(15_000),
			});
		} catch {
			res = null;
		}
		if (res?.ok) {
			let recorded: Recorded;
			try {
				recorded = (await res.json()) as Recorded;
			} catch {
				settleWaiting(lang);
				return retryLater(lang);
			}
			write(read().filter((p) => p.id !== next.id));
			failures = 0;
			settle(next.id, recorded);
			continue;
		}
		if (res && res.status >= 400 && res.status < 500) {
			const status = res.status;
			refusedNow.add(next.id);
			write(read().map((p) => (p.id === next.id ? { ...p, refused: status } : p)));
			settle(next.id, null);
			continue;
		}
		settleWaiting(lang);
		return retryLater(lang);
	}
}

export function flushOutbox(lang: string): Promise<void> {
	running ??= drain(lang).finally(() => {
		running = null;
	});
	return running;
}

export function watchOutbox(lang: () => string | null): () => void {
	const again = () => {
		const code = lang();
		if (code) void flushOutbox(code);
	};
	window.addEventListener("focus", again);
	window.addEventListener("online", again);
	again();
	return () => {
		window.removeEventListener("focus", again);
		window.removeEventListener("online", again);
	};
}

export function _resetOutboxForTests(): void {
	clearTimeout(retry);
	retry = undefined;
	failures = 0;
	running = null;
	waiters.clear();
}
