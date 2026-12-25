import type { PlanTask, TaskKind } from "./curriculum.ts";
import { dayKey, type ReviewCard, type ReviewLogEntry } from "./review.ts";
import { strandBalance, type Strand, type StrandDay } from "./strands.ts";

export interface PracticeDay {
	day: string;
	minutes: number;
	lessons: number;
	attempts: number;
	recalled: number;
	recovered: number;
	examples: string[];
}

export const HISTORY_DAYS = 14;

export function practiceHistory(
	days: readonly Pick<PracticeDay, "day" | "minutes" | "lessons">[],
	entries: readonly ReviewLogEntry[],
	tz?: number,
	cards: Readonly<Record<string, Pick<ReviewCard, "lemma">>> = {},
): PracticeDay[] {
	const history: PracticeDay[] = days.map(({ day, minutes, lessons }) => ({
		day,
		minutes,
		lessons,
		attempts: 0,
		recalled: 0,
		recovered: 0,
		examples: [],
	}));
	const byDay = new Map(history.map((day) => [day.day, day]));
	const lastAttempt = new Map<string, string>();
	const missed = new Set<string>();
	for (const entry of entries) {
		const time = Date.parse(entry.reviewedAt);
		if (!Number.isFinite(time)) continue;
		const day = byDay.get(dayKey(new Date(time), tz));
		if (!day) continue;
		const id = entry.cardId;
		const first = lastAttempt.get(id) !== day.day;
		lastAttempt.set(id, day.day);
		if (first && entry.elapsedDays >= 1) {
			day.attempts++;
			if (entry.verdict === "exact" && !entry.hints && !entry.picked) {
				day.recalled++;
				if (missed.delete(id)) {
					day.recovered++;
					const lemma = cards[id]?.lemma;
					if (lemma && day.examples.length < 3 && !day.examples.includes(lemma)) day.examples.push(lemma);
				}
			}
		}
		if (entry.verdict === "wrong") missed.add(id);
	}
	return history;
}

const focusStrands: Partial<Record<TaskKind, Strand>> = {
	listen: "input",
	read: "input",
	watch: "input",
	speak: "output",
	write: "output",
	fluency: "fluency",
	lesson: "form",
	strengthen: "form",
};

const focusReasons: Record<Strand, string> = {
	input: "Listening and reading got the least time over the past week.",
	output: "Speaking and writing got the least time over the past week.",
	fluency: "Speed practice got the least time over the past week.",
	form: "Words and rules got the least time over the past week.",
};

export function readingFirst(priorDays: readonly StrandDay[], dayOfYear: number) {
	const last = priorDays.findLast((day) => day.listens || day.reads);
	if (!last) return false;
	return last.listens && last.reads ? dayOfYear % 2 === 0 : Boolean(last.listens);
}

function practiced(task: PlanTask, yesterday: StrandDay) {
	switch (task.id) {
		case "listen":
			return !!yesterday.listens;
		case "read":
			return !!yesterday.reads;
		case "watch":
			return !!yesterday.watches;
		case "speak":
			return !!yesterday.speaks;
		case "exam":
			return false;
		case "write":
			return !!yesterday.writings;
		case "fluency":
			return !!(yesterday.fasts || yesterday.rereads || yesterday.sounds);
		default:
			return !!yesterday.lessons;
	}
}

export function practiceFocus(
	tasks: PlanTask[],
	priorDays: readonly StrandDay[],
	dayOfYear: number,
	availableMinutes: number,
	story?: string,
): PlanTask | undefined {
	const balance = strandBalance(priorDays);
	if (!balance.total) return undefined;
	const yesterday = priorDays.at(-1)!;
	const choices = tasks.filter(
		(t) => focusStrands[t.id] && t.minutes <= availableMinutes && (t.id !== "read" || story),
	);
	const repair = choices.find((t) => t.id === "strengthen");
	if (repair && (!yesterday.lessons || dayOfYear % 3 === 0)) {
		return { ...repair, reason: "A recent mistake is ready for another try." };
	}
	const fresh = choices.filter((t) => !practiced(t, yesterday));
	const pool = fresh.length ? fresh : choices;
	const least = Math.min(...pool.map((t) => balance.minutes[focusStrands[t.id]!]));
	const tied = pool.filter((t) => balance.minutes[focusStrands[t.id]!] === least);
	if (!tied.length) return undefined;
	const focus = tied[dayOfYear % tied.length]!;
	const strand = focusStrands[focus.id]!;
	const reason =
		strand === balance.behind
			? focusReasons[strand]
			: focus.id === "lesson"
				? "Continue your current chapter."
				: focus.id === "strengthen"
					? "Try a recent mistake again."
					: fresh.length && choices.some((t) => practiced(t, yesterday))
						? "A change from yesterday’s practice."
						: undefined;
	return { ...focus, reason: focus.reason ?? reason };
}
