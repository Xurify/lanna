import { tokenize } from "./reading.ts";
import { understood, type ListenItem, type ListenVerdict } from "./listen.ts";

const WATCH_REP_GAPS = [1, 3, 7] as const;
export type WatchStep = 0 | 1 | 2;
const LAST_STEP = (WATCH_REP_GAPS.length - 1) as WatchStep;
const TOMORROW = WATCH_REP_GAPS[0];
export const WATCH_REP_PER_SESSION = 3;
const ITEM_PREFIX = "watch:";

export interface WatchRep {
	id: string;
	text: string;
	en?: string;
	videoId: string;
	title: string;
	added: string;
	step: WatchStep;
	due: string;
	retiredAt?: string;
}

function watchRepId(videoId: string, segment: number): string {
	return `${videoId}:${segment}`;
}

function watchItemId(repId: string): string {
	return `${ITEM_PREFIX}${repId}`;
}

export function isWatchItem(itemId: string): boolean {
	return itemId.startsWith(ITEM_PREFIX);
}

export function watchRepOfItem(itemId: string): string {
	return itemId.slice(ITEM_PREFIX.length);
}

export function dayAfter(day: string, days: number): string {
	return new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

export function missedWatchReps(
	video: { id: string; title: string; segments: readonly { i: number; sk: string; en: string }[] },
	stats: readonly { i: number; got: "first" | "after" | "no" }[],
	day: string,
): WatchRep[] {
	const out: WatchRep[] = [];
	for (const s of stats) {
		if (s.got === "first") continue;
		const seg = video.segments.find((x) => x.i === s.i);
		const text = seg?.sk.trim();
		if (!seg || !text) continue;
		const en = seg.en.trim();
		out.push({
			id: watchRepId(video.id, seg.i),
			text,
			...(en ? { en } : {}),
			videoId: video.id,
			title: video.title,
			added: day,
			step: 0,
			due: dayAfter(day, TOMORROW),
		});
	}
	return out;
}

export function scheduleWatchRep(
	rep: WatchRep,
	answer: { verdict: ListenVerdict; peeked?: boolean },
	now: { day: string; at: string },
): WatchRep {
	if (understood([answer]) > 0) {
		if (rep.step >= LAST_STEP) return { ...rep, retiredAt: now.at };
		const step = (rep.step + 1) as WatchStep;
		return { ...rep, step, due: dayAfter(now.day, WATCH_REP_GAPS[step]) };
	}
	if (answer.verdict === "accents" && !answer.peeked) return { ...rep, due: dayAfter(now.day, TOMORROW) };
	return { ...rep, step: 0, due: dayAfter(now.day, TOMORROW) };
}

const cmp = (x: string, y: string) => (x < y ? -1 : x > y ? 1 : 0);

export function dueWatchReps(reps: readonly WatchRep[], day: string, max = WATCH_REP_PER_SESSION): WatchRep[] {
	return reps
		.filter((r) => !r.retiredAt && r.due <= day)
		.sort((a, b) => cmp(a.due, b.due) || cmp(a.added, b.added) || cmp(a.id, b.id))
		.slice(0, max);
}

export function watchListenItem(rep: WatchRep): ListenItem {
	const words = tokenize(rep.text).filter((t) => t.word && !/^\p{N}+$/u.test(t.text)).length;
	return {
		id: watchItemId(rep.id),
		slug: "",
		lemma: "",
		gloss: "",
		sentence: rep.text,
		translation: rep.en ?? "",
		options: [],
		stretch: [],
		coverage: 1,
		words,
		source: { kind: "watch", title: rep.title },
	};
}
