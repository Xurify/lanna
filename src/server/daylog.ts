import { buildDayLog, localDay, type DayLog } from "../core/index.ts";
import { progressStore } from "../store/progress.ts";
import { readLessonLog } from "../store/corpus.ts";
import { reviewStore } from "../store/review.ts";
import { storyStore } from "../store/stories.ts";

function read(tz: number) {
	const lessons = readLessonLog();
	const reviews = reviewStore.readLog();
	const cards = Object.values(reviewStore.readCards());
	const days = progressStore.read().days;
	const reads = storyStore.readsSnapshot().entries;
	const storyTitles = new Map(storyStore.listSnapshot().entries.map((s) => [s.id, s.title]));
	const logFor = (key: string) =>
		buildDayLog(key, { lessons, reviews, cards, reads, storyTitles, record: days[key], tz });
	return { lessons, reviews, reads, days, logFor };
}

export function dayLog(day: string, tz = 0): DayLog {
	return read(tz).logFor(day);
}

export function dayLogDays(today: string, tz = 0, limit = 30): DayLog[] {
	const { lessons, reviews, reads, days, logFor } = read(tz);
	const keys = new Set<string>([today]);
	for (const e of lessons) keys.add(e.day);
	for (const r of reads) keys.add(r.day);
	for (const r of reviews) keys.add(localDay(r.reviewedAt, tz));
	for (const [d, rec] of Object.entries(days))
		if ((rec.xp ?? 0) > 0 || (rec.reviews ?? 0) > 0 || (rec.lessons ?? 0) > 0) keys.add(d);
	return [...keys]
		.filter((d) => d <= today)
		.sort()
		.reverse()
		.slice(0, limit)
		.map(logFor);
}
