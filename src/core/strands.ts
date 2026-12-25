// Nation (2007): a well-balanced course gives roughly a quarter of its time to each of four strands: input, output, form and fluency.
// No more than a quarter should go to deliberate study.

import type { TimedActivity } from "./active-time.ts";

export type Strand = "input" | "output" | "form" | "fluency";

export const STRANDS: Array<{ id: Strand; title: string; line: string }> = [
	{ id: "input", title: "Input", line: "Listen, Read, Watch, Story — understanding the message" },
	{ id: "output", title: "Speaking", line: "Speak, Talk — saying it before you are sure" },
	{ id: "form", title: "Words & rules", line: "Lessons, Review, the tutor — deliberate study" },
	{ id: "fluency", title: "Speed", line: "Blitz, re-read, Speed — fast with what you know" },
];

export const STRAND_TARGET = 0.25;

export interface StrandDay {
	minutesBy?: Partial<Record<TimedActivity, number>>;
	lessons?: number;
	reviews?: number;
	blitz?: number;
	talks?: number;
	stories?: number;
	tutors?: number;
	reads?: number;
	listens?: number;
	watches?: number;
	speaks?: number;
	rereads?: number;
	fasts?: number;
	writings?: number;
	sounds?: number;
	exams?: number;
}

export const STRAND_MINUTES = {
	lesson: 3,
	review: 0.25,
	blitz: 1,
	talk: 6,
	story: 6,
	tutor: 6,
	read: 4,
	listen: 4,
	watch: 8,
	speak: 6,
	writing: 5,
	reread: 3,
	fast: 3,
} as const;

export interface StrandBalance {
	minutes: Record<Strand, number>;
	total: number;
	estimated: number;
	share: Record<Strand, number>;
	behind: Strand | null;
	target: number;
}

export function strandParts(day: StrandDay): { minutes: Record<Strand, number>; estimated: number } {
	let estimated = 0;
	const timed = (activity: TimedActivity, count: number | undefined, per: number): number => {
		const measured = day.minutesBy?.[activity];
		if (measured !== undefined) return measured;
		const guess = (count ?? 0) * per;
		estimated += guess;
		return guess;
	};
	const untimed = (count: number | undefined, per: number): number => {
		const guess = (count ?? 0) * per;
		estimated += guess;
		return guess;
	};
	return {
		minutes: {
			input:
				timed("listen", day.listens, STRAND_MINUTES.listen) +
				timed("read", day.reads, STRAND_MINUTES.read) +
				timed("watch", day.watches, STRAND_MINUTES.watch) +
				untimed(day.stories, STRAND_MINUTES.story),
			output:
				untimed(day.talks, STRAND_MINUTES.talk) +
				timed("speak", day.speaks, STRAND_MINUTES.speak) +
				timed("writing", day.writings, STRAND_MINUTES.writing),
			form:
				timed("lesson", day.lessons, STRAND_MINUTES.lesson) +
				timed("review", day.reviews, STRAND_MINUTES.review) +
				untimed(day.tutors, STRAND_MINUTES.tutor) +
				timed("ear-gym", undefined, 0),
			fluency:
				timed("blitz", day.blitz, STRAND_MINUTES.blitz) +
				timed("reread", day.rereads, STRAND_MINUTES.reread) +
				timed("fast", day.fasts, STRAND_MINUTES.fast),
		},
		estimated,
	};
}

export function strandMinutes(day: StrandDay): Record<Strand, number> {
	return strandParts(day).minutes;
}

export function strandBalance(days: readonly StrandDay[]): StrandBalance {
	const minutes: Record<Strand, number> = { input: 0, output: 0, form: 0, fluency: 0 };
	let estimated = 0;
	for (const d of days) {
		const part = strandParts(d);
		for (const s of STRANDS) minutes[s.id] += part.minutes[s.id];
		estimated += part.estimated;
	}
	for (const s of STRANDS) minutes[s.id] = Math.round(minutes[s.id] * 10) / 10;
	const total = Math.round(STRANDS.reduce((n, s) => n + minutes[s.id], 0) * 10) / 10;
	const share: Record<Strand, number> = { input: 0, output: 0, form: 0, fluency: 0 };
	if (total > 0) for (const s of STRANDS) share[s.id] = minutes[s.id] / total;
	const behind = total > 0 ? STRANDS.map((s) => s.id).sort((a, b) => share[a] - share[b])[0]! : null;
	return {
		minutes,
		total,
		estimated: Math.min(total, Math.round(estimated * 10) / 10),
		share,
		behind: behind !== null && share[behind] < STRAND_TARGET ? behind : null,
		target: STRAND_TARGET,
	};
}

export function strandCaption(b: StrandBalance): string {
	const quarter = "The line marks a quarter.";
	if (b.total <= 0) return `Measured while you practice. ${quarter}`;
	const total = Math.round(b.total);
	const guessed = Math.round(b.estimated);
	if (guessed <= 0) return `${total} min this week, measured while you were active. ${quarter}`;
	if (guessed >= total) return `About ${total} min this week, counted from each activity's planned minutes. ${quarter}`;
	return `${total} min this week: ${total - guessed} measured while you were active, ${guessed} counted from planned minutes (tutor, Talk, Story and older days). ${quarter}`;
}

export function strandAdvice(b: StrandBalance): string {
	if (b.total === 0)
		return "Nothing counted yet this week. Nation's four strands suggest about a quarter of the time in each.";
	const over = STRANDS.filter((s) => b.share[s.id] > 0.5).map((s) => s.title);
	const name = (s: Strand) => STRANDS.find((x) => x.id === s)!.title;
	if (!b.behind) return "Close to a quarter each, the balance Nation suggests for a course.";
	const pct = Math.round(b.share[b.behind] * 100);
	const where: Record<Strand, string> = {
		input: "Listen, Read or Watch",
		output: "A spoken scene",
		form: "A lesson or the review deck",
		fluency: "A Blitz, a timed re-read or a Speed round",
	};
	return `${name(b.behind)} is furthest behind at ${pct}%${over.length ? ` while ${over.join(" and ")} ${over.length > 1 ? "are" : "is"} over half` : ""}. ${where[b.behind]} is the quickest way to catch up.`;
}
