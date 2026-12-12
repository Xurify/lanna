import { allUnits } from "../core/lesson.ts";
import { dayKey } from "../core/review.ts";
import { SKILL_DAYS, skillWeeks } from "../core/skill-progress.ts";
import { readLessonLogSnapshot } from "../store/corpus.ts";
import { progressStore } from "../store/progress.ts";
import { reviewStore } from "../store/review.ts";
import { speakStore } from "../store/speak.ts";
import { storyStore } from "../store/stories.ts";

export function skillProgress(now: Date, tz: number) {
	const since = now.getTime() - SKILL_DAYS * 86400000;
	const seen = new Set<string>();
	const speech = speakStore.list().flatMap((entry) => {
		if (!entry.endedAt || seen.has(entry.id)) return [];
		const time = Date.parse(entry.endedAt);
		if (!Number.isFinite(time) || time < since || time > now.getTime()) return [];
		seen.add(entry.id);
		const result = speakStore.get(entry.id)?.pron;
		return result ? [{ day: dayKey(new Date(time), tz), clear: result.clear, lines: result.lines }] : [];
	});
	return skillWeeks(now, tz, {
		days: progressStore.readSnapshot().record.days,
		reviews: reviewStore.readLogSummarySnapshot(since).recentEntries,
		lessons: readLessonLogSnapshot().entries,
		grammarUnits: new Set(
			allUnits()
				.filter((u) => (u.kind ?? "grammar") === "grammar")
				.map((u) => u.id),
		),
		stories: storyStore.readsSnapshot().entries,
		speech,
	});
}
