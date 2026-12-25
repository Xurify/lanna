import { allUnits } from "./lesson.ts";
import { readingSupport, type ReadLogEntry } from "./reading.ts";
import { strandParts, type StrandDay } from "./strands.ts";
import type { Strand } from "./strands.ts";

export interface DayLogLesson {
	at: string;
	day: string;
	unit: string;
	mode: string;
	ms?: number;
	correct: number;
	total: number;
	reps: Array<{
		unit?: string;
		lemma?: string;
		gloss?: string;
		sentence?: string;
		answer: string;
		given?: string;
		verdict: string;
		again?: boolean;
		first?: { given: string; verdict: string };
	}>;
}

export interface DayLogReview {
	cardId: string;
	given: string;
	verdict: string;
	reviewedAt: string;
	ms?: number;
}

export interface DayLogCard {
	id: string;
	lemma: string;
	gloss: string;
	sentence: string;
	answer: string;
	createdAt: string;
}

export interface DayEntry {
	at: string;
	time: string;
	kind: string;
	title: string;
	line: string;
}

export interface DayLog {
	day: string;
	entries: DayEntry[];
	rules: Array<{ time: string; unit: string; title: string; rule: string }>;
	words: Array<{ time: string; lemma: string; gloss: string }>;
	mistakes: Array<{ time: string; title: string; given: string; answer: string; sentence: string }>;
	strands: { minutes: Record<Strand, number>; total: number; estimated: number };
	also: string[];
}

interface DayLogInput {
	lessons: readonly DayLogLesson[];
	reads?: readonly Pick<ReadLogEntry, "storyId" | "at" | "day" | "correct" | "total" | "tapped" | "ms">[];
	storyTitles?: ReadonlyMap<string, string>;
	reviews: readonly DayLogReview[];
	cards: readonly DayLogCard[];
	record?:
		| (StrandDay & {
				stories?: number;
				talks?: number;
				tutors?: number;
				reads?: number;
				watches?: number;
				rereads?: number;
		  })
		| undefined;
	tz: number;
}

const TASK_NAME: Record<string, string> = {
	blitz: "Blitz",
	mixups: "Mix-ups",
	personal: "Your plan",
	listen: "Listen",
	speak: "Speak",
	fluency: "Speed",
	"ear-gym": "Ear gym",
};

const SITTING_GAP_MS = 20 * 60_000;

export function localTime(iso: string, tz: number): string {
	const d = new Date(new Date(iso).getTime() - tz * 60_000);
	return `${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`;
}

export function localDay(iso: string, tz: number): string {
	return new Date(new Date(iso).getTime() - tz * 60_000).toISOString().slice(0, 10);
}

function titleOf(e: DayLogLesson): string {
	const info = allUnits().find((u) => u.id === e.unit);
	if (info && e.mode === "lesson") return `${info.kind === "words" ? "Words" : "Grammar"}: ${info.title}`;
	return info?.title ?? TASK_NAME[e.mode] ?? e.unit;
}

function minutesLabel(ms: number | undefined): string {
	if (ms === undefined) return "";
	if (ms < 45_000) return "under a minute";
	return `${Math.max(1, Math.round(ms / 60_000))} min`;
}

function counted(n: number | undefined, one: string, many: string): string | null {
	if (!n) return null;
	return `${n} ${n === 1 ? one : many}`;
}

export function buildDayLog(day: string, input: DayLogInput): DayLog {
	const { tz } = input;
	const lessons = input.lessons
		.filter((e) => e.day === day && e.mode !== "placement")
		.sort((a, b) => a.at.localeCompare(b.at));
	const reviews = input.reviews
		.filter((r) => localDay(r.reviewedAt, tz) === day)
		.sort((a, b) => a.reviewedAt.localeCompare(b.reviewedAt));
	const cards = new Map(input.cards.map((c) => [c.id, c]));

	const entries: DayEntry[] = [];
	const rules: DayLog["rules"] = [];
	const mistakes: DayLog["mistakes"] = [];
	const met = new Set<string>();

	const seenStories = new Set<string>();
	let readings = 0;
	for (const read of input.reads ?? []) {
		const reread = seenStories.has(read.storyId);
		seenStories.add(read.storyId);
		if (read.day !== day) continue;
		readings++;
		const title = input.storyTitles?.get(read.storyId);
		const parts = [
			read.total ? `${read.correct} of ${read.total} right` : "",
			readingSupport(read.tapped?.length, reread),
			read.ms === undefined ? "" : `${minutesLabel(read.ms)} elapsed`,
		];
		entries.push({
			at: read.at,
			time: localTime(read.at, tz),
			kind: "read",
			title: title ? `Read · ${title}` : "Read",
			line: parts.filter(Boolean).join(" · "),
		});
	}

	for (const e of lessons) {
		const time = localTime(e.at, tz);
		const info = allUnits().find((u) => u.id === e.unit);
		const parts = [e.total > 0 ? `${e.correct} of ${e.total} right` : "", minutesLabel(e.ms)].filter(Boolean);
		entries.push({ at: e.at, time, kind: e.mode, title: titleOf(e), line: parts.join(", ") || "Finished" });
		if (info && info.kind !== "words" && e.mode === "lesson" && !met.has(info.id)) {
			met.add(info.id);
			rules.push({ time, unit: info.id, title: info.title, rule: info.rule });
		}
		for (const r of e.reps) {
			const wrongFirst = r.first ? r.first.verdict === "wrong" : r.verdict === "wrong" && !r.again;
			const given = (r.first?.given ?? r.given ?? "").trim();
			if (wrongFirst && !r.again && given && given !== r.answer)
				mistakes.push({ time, title: info?.title ?? titleOf(e), given, answer: r.answer, sentence: r.sentence ?? "" });
		}
	}

	let sitting: DayLogReview[] = [];
	const flush = () => {
		if (!sitting.length) return;
		const first = sitting[0]!;
		const right = sitting.filter((r) => r.verdict === "exact").length;
		const ms = sitting.reduce((n, r) => n + (r.ms ?? 0), 0);
		const parts = [
			`${sitting.length} ${sitting.length === 1 ? "answer" : "answers"}`,
			`${right} right`,
			ms > 0 ? minutesLabel(ms) : "",
		].filter(Boolean);
		entries.push({
			at: first.reviewedAt,
			time: localTime(first.reviewedAt, tz),
			kind: "review",
			title: "Review",
			line: parts.join(", "),
		});
		sitting = [];
	};
	let last = 0;
	for (const r of reviews) {
		const t = new Date(r.reviewedAt).getTime();
		if (sitting.length && t - last > SITTING_GAP_MS) flush();
		sitting.push(r);
		last = t;
		const card = cards.get(r.cardId);
		const given = r.given.trim();
		if (r.verdict === "wrong" && card && given && given !== card.answer)
			mistakes.push({
				time: localTime(r.reviewedAt, tz),
				title: "Review",
				given,
				answer: card.answer,
				sentence: card.sentence,
			});
	}
	flush();
	entries.sort((a, b) => a.at.localeCompare(b.at));
	mistakes.sort((a, b) => a.time.localeCompare(b.time));

	const words = input.cards
		.filter((c) => c.createdAt && localDay(c.createdAt, tz) === day)
		.sort((a, b) => a.createdAt.localeCompare(b.createdAt))
		.map((c) => ({ time: localTime(c.createdAt, tz), lemma: c.lemma, gloss: c.gloss }));

	const parts = strandParts(input.record ?? {});
	const total = parts.minutes.input + parts.minutes.output + parts.minutes.form + parts.minutes.fluency;
	const rec = input.record;
	const also = [
		counted(Math.max(0, (rec?.reads ?? 0) - readings), "episode read", "episodes read"),
		counted(rec?.watches, "video watched", "videos watched"),
		counted(rec?.stories, "story told", "stories told"),
		counted(rec?.writings, "text written", "texts written"),
		counted(rec?.exams, "chapter exam", "chapter exams"),
		counted(rec?.sounds, "sound practiced", "sounds practiced"),
		counted(rec?.talks, "talk in writing", "talks in writing"),
		counted(rec?.tutors, "tutor session", "tutor sessions"),
		counted(rec?.rereads, "timed re-read", "timed re-reads"),
	].filter((x): x is string => x !== null);

	return {
		day,
		entries,
		rules,
		words,
		mistakes,
		strands: { minutes: parts.minutes, total, estimated: parts.estimated },
		also,
	};
}

export function dayLogIsEmpty(log: DayLog): boolean {
	return log.entries.length === 0 && log.words.length === 0 && log.also.length === 0 && log.strands.total === 0;
}
