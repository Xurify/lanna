import { countsAsFirstTry, type FirstAnswer } from "./first-try.ts";
import { practiceHistory } from "./practice-week.ts";
import { dayKey, type ReviewLogEntry } from "./review.ts";
import type { ReadLogEntry } from "./reading.ts";

export const skillNames = ["Vocabulary", "Grammar", "Listening", "Speaking", "Reading"] as const;
export type Skill = (typeof skillNames)[number];
export interface SkillScore {
	right: number;
	total: number;
}
export interface SkillWeek {
	start: string;
	end: string;
	scores: Record<Skill, SkillScore>;
}

interface Attempt {
	kind: string;
	unit: string;
	first?: FirstAnswer;
	again?: boolean;
	assisted: boolean;
	verdict: string;
	replays?: number;
	peeked?: boolean;
}

interface PracticeLogs {
	reviews: readonly ReviewLogEntry[];
	lessons: readonly { day: string; mode: string; reps: readonly Attempt[] }[];
	grammarUnits: ReadonlySet<string>;
	stories: readonly Pick<ReadLogEntry, "day" | "storyId" | "correct" | "total" | "tapped">[];
	speech: readonly { day: string; lines: number; clear: number }[];
}

export const SKILL_DAYS = 35;
export function skillWeeks(now: Date, tz: number, logs: PracticeLogs): SkillWeek[] {
	const today = Date.parse(dayKey(now, tz));
	const days = Array.from({ length: SKILL_DAYS }, (_, i) =>
		new Date(today - (SKILL_DAYS - 1 - i) * 86400000).toISOString().slice(0, 10),
	);
	const weeks = Array.from({ length: 5 }, (_, i) => ({
		start: days[i * 7]!,
		end: days[i * 7 + 6]!,
		scores: Object.fromEntries(skillNames.map((name) => [name, { right: 0, total: 0 }])) as Record<Skill, SkillScore>,
	}));
	const byDay = new Map(days.map((day, i) => [day, weeks[Math.floor(i / 7)]!.scores]));
	function record(day: string, skill: Skill, right: number, total = 1) {
		const score = byDay.get(day)?.[skill];
		if (!score || !Number.isInteger(right) || !Number.isInteger(total) || right < 0 || right > total) return;
		score.right += right;
		score.total += total;
	}
	const reviews = practiceHistory(
		days.map((day) => ({ day, minutes: 0, lessons: 0 })),
		logs.reviews,
		tz,
	);
	for (const d of reviews) record(d.day, "Vocabulary", d.recalled, d.attempts);
	for (const lesson of logs.lessons) {
		if (!byDay.has(lesson.day)) continue;
		for (const rep of lesson.reps) {
			if (
				lesson.mode === "listen" &&
				rep.kind === "meaning" &&
				typeof rep.peeked === "boolean" &&
				typeof rep.replays === "number"
			) {
				record(lesson.day, "Listening", Number(rep.verdict === "exact" && !rep.peeked && rep.replays === 0));
			}
			if (lesson.mode === "lesson" && logs.grammarUnits.has(rep.unit) && countsAsFirstTry(rep)) {
				record(lesson.day, "Grammar", Number(rep.first?.verdict === "exact" && !rep.assisted));
			}
		}
	}
	const seen = new Set<string>();
	for (const story of logs.stories) {
		if (seen.has(story.storyId)) continue;
		seen.add(story.storyId);
		if (story.tapped?.length === 0) record(story.day, "Reading", story.correct, story.total);
	}
	for (const session of logs.speech) record(session.day, "Speaking", session.clear, session.lines);
	return weeks;
}

export function percent(score: SkillScore) {
	return score.total ? Math.round((100 * score.right) / score.total) : null;
}
