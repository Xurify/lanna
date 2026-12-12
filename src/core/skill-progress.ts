import type { TimedActivity } from "./active-time.ts";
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
	evidence?: ReturnType<typeof emptyEvidence>;
	tutorHref?: string;
}

function emptyScore(): SkillScore {
	return { right: 0, total: 0 };
}

function emptyEvidence() {
	return {
		grammarAccents: 0,
		listeningAssisted: emptyScore(),
		listeningReplayed: emptyScore(),
		listeningMeaning: emptyScore(),
		speakingMinutes: 0,
		firstReads: 0,
		withLookups: { reads: 0, ...emptyScore() },
		rereads: { reads: 0, ...emptyScore() },
	};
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
	days?: Readonly<Record<string, { minutesBy?: Partial<Record<TimedActivity, number>> }>>;
}

function record(score: SkillScore, right: number, total = 1) {
	if (!Number.isInteger(right) || !Number.isInteger(total) || right < 0 || right > total) return;
	score.right += right;
	score.total += total;
}

export const SKILL_DAYS = 35;
export function skillWeeks(now: Date, tz: number, logs: PracticeLogs) {
	const today = Date.parse(dayKey(now, tz));
	const days = Array.from({ length: SKILL_DAYS }, (_, i) =>
		new Date(today - (SKILL_DAYS - 1 - i) * 86400000).toISOString().slice(0, 10),
	);
	const weeks = Array.from({ length: 5 }, (_, i) => ({
		start: days[i * 7]!,
		end: days[i * 7 + 6]!,
		scores: Object.fromEntries(skillNames.map((name) => [name, emptyScore()])) as Record<Skill, SkillScore>,
		evidence: emptyEvidence(),
	}));
	const byDay = new Map(days.map((day, i) => [day, weeks[Math.floor(i / 7)]!]));
	const reviews = practiceHistory(
		days.map((day) => ({ day, minutes: 0, lessons: 0 })),
		logs.reviews,
		tz,
	);
	for (const d of reviews) {
		const week = byDay.get(d.day)!;
		record(week.scores.Vocabulary, d.recalled, d.attempts);
		const minutes = logs.days?.[d.day]?.minutesBy?.speak ?? 0;
		if (Number.isFinite(minutes) && minutes > 0) week.evidence.speakingMinutes += minutes;
	}
	for (const lesson of logs.lessons) {
		const week = byDay.get(lesson.day);
		if (!week) continue;
		const { scores, evidence } = week;
		for (const rep of lesson.reps) {
			if (lesson.mode === "listen") {
				const { replays, peeked } = rep;
				if (typeof peeked !== "boolean" || replays === undefined || !Number.isInteger(replays) || replays < 0) continue;
				const helped = rep.assisted || peeked;
				const exact = rep.verdict === "exact";
				const independent = exact && !helped && replays === 0;
				if (rep.kind === "meaning") record(evidence.listeningMeaning, Number(independent));
				if (rep.kind === "dictation") {
					record(scores.Listening, Number(independent));
					if (helped) record(evidence.listeningAssisted, Number(exact));
					else if (replays) record(evidence.listeningReplayed, Number(exact));
				}
			}
			if (lesson.mode === "lesson" && logs.grammarUnits.has(rep.unit) && countsAsFirstTry(rep)) {
				record(scores.Grammar, Number(rep.first?.verdict === "exact" && !rep.assisted));
				if (rep.first?.verdict === "accents" && !rep.assisted) evidence.grammarAccents++;
			}
		}
	}
	const seen = new Set<string>();
	for (const story of logs.stories) {
		const reread = seen.has(story.storyId);
		seen.add(story.storyId);
		const week = byDay.get(story.day);
		if (!week) continue;
		if (!reread && story.tapped?.length === 0) {
			week.evidence.firstReads++;
			record(week.scores.Reading, story.correct, story.total);
		} else if (reread || story.tapped?.length) {
			const group = reread ? week.evidence.rereads : week.evidence.withLookups;
			group.reads++;
			record(group, story.correct, story.total);
		}
	}
	for (const session of logs.speech) {
		const week = byDay.get(session.day);
		if (week) record(week.scores.Speaking, session.clear, session.lines);
	}
	return weeks;
}

export function percent(score: SkillScore) {
	return score.total ? Math.round((100 * score.right) / score.total) : null;
}
