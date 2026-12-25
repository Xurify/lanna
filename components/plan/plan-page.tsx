"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { LearningNav } from "@/components/learning-nav";
import { useSettingsDialog } from "@/components/settings/settings-context";
import { PROGRESS_LINKS } from "@/lib/nav";
import { FlagIcon } from "lucide-react";
import { cn } from "@/lib/utils";

import { HoursSheet } from "@/components/hours-sheet";
import { Timeline } from "@/components/milestones/milestones-page";
import { WeakSpots } from "@/components/daily-plan";
import { StampBook } from "@/components/stamp";
import { Skills } from "@/components/plan/skills";
import type { SkillWeek } from "@/src/core";
import { PracticeWeek } from "@/components/practice-week";
import { ChapterProgress } from "@/components/chapter-progress";
import { SourcesNote } from "@/components/sources/sources-note";
import { LevelProgress, StrandBars, StreakCalendar, WeekXpChart } from "@/components/quiet/charts";
import type { ChartData } from "@/components/quiet/chart-data";
import {
	DEFAULT_DAYS_PER_WEEK,
	GUIDED_HOURS,
	knownLanguages,
	LEVEL_CAN_DO,
	levelDates,
	MIN_PACE_DAYS,
	PACE_WINDOW_DAYS,
	paceEta,
	purposePhrase,
	type ArcStepState,
	type ChapterState,
	type LearnerGoal,
	type PracticeDay,
	type WeakSpotSummary,
} from "@/src/core";
import type { LearnerFacts, MilestoneEstimate, StampState, TrailLog } from "@/src/core";

interface PlanReport {
	facts: LearnerFacts;
	milestones: MilestoneEstimate[];
	generatedAt: string;
}

function monthOf(iso: string | null): string | null {
	if (!iso) return null;
	return new Date(`${iso}T12:00:00`).toLocaleDateString("en-GB", { month: "long", year: "numeric" });
}

function clock(minutes: number): string {
	if (minutes < 60) return `${minutes} min`;
	const h = Math.floor(minutes / 60);
	return minutes % 60 === 0 ? `${h} h` : `${h} h ${minutes % 60} min`;
}

function hoursText(h: number): string {
	return h < 10 ? String(Math.round(h * 10) / 10) : String(Math.round(h));
}

const CARD = "q-card mt-5 p-5";
const H2 = "text-[13px] font-semibold text-ink-2";

export function PlanPage({
	language,
	skills,
	goal,
	practice,
	chapter,
	steps = [],
	chapterDay,
	report,
	weak,
	stamps = null,
	log = null,
	charts = null,
}: {
	language: string;
	skills: SkillWeek[];
	goal: LearnerGoal;
	practice: PracticeDay[];
	chapter?: ChapterState;
	steps?: ArcStepState[];
	chapterDay?: number;
	report: PlanReport | null;
	weak: WeakSpotSummary[];
	stamps?: StampState[] | null;
	log?: TrailLog | null;
	charts?: ChartData | null;
}) {
	const settings = useSettingsDialog();
	const minutes = goal.minutesPerDay;
	const days = goal.daysPerWeek ?? DEFAULT_DAYS_PER_WEEK;
	const [hoursOpen, setHoursOpen] = useState(false);

	const facts = report?.facts ?? null;
	const now = useMemo(() => new Date(report?.generatedAt ?? Date.now()), [report]);
	const hoursDone = facts?.hoursDone ?? 0;

	const dates = useMemo(
		() => levelDates({ goal: goal.level, hoursDone, minutesPerDay: minutes, daysPerWeek: days, now }),
		[goal.level, hoursDone, minutes, days, now],
	);
	const target = dates[dates.length - 1]!;

	const milestones = useMemo(
		() => [...(report?.milestones ?? [])].sort((a, b) => (a.eta.daysPlanned ?? 1e9) - (b.eta.daysPlanned ?? 1e9)),
		[report],
	);

	const paceKnown = (facts?.paceDays ?? 0) >= MIN_PACE_DAYS;
	const paceDate = facts
		? paceEta(Math.max(0, GUIDED_HOURS[goal.level] - hoursDone), facts.paceMinutes, facts.paceDays, now)
		: null;

	const purposes = (goal.purposes ?? [])
		.map((p) =>
			p === "other" && goal.purposeNote
				? goal.purposeNote.length > 60
					? `${goal.purposeNote.slice(0, 57).trimEnd()}…`
					: goal.purposeNote
				: purposePhrase(p),
		)
		.join(", ");
	const topHours = GUIDED_HOURS[goal.level];

	return (
		<div className="relative min-h-dvh bg-background">
			<LearningNav />
			<main className="learning-column pt-5 pb-20 sm:pt-6" data-testid="plan">
				<Skills key={language} weeks={skills} language={language} />
				{chapter && <ChapterProgress chapter={chapter} steps={steps} day={chapterDay} />}
				<nav aria-label="Progress details" className="mt-4 flex flex-wrap gap-x-5">
					{PROGRESS_LINKS.map((link) => (
						<Link
							key={link.href}
							href={link.href}
							className="inline-flex min-h-11 items-center text-sm font-semibold text-ink-2 underline decoration-line-2 underline-offset-4 hover:text-foreground"
						>
							{link.label}
						</Link>
					))}
				</nav>
				<details className="mt-4 border-t border-border pt-3">
					<summary className="cursor-pointer py-2 text-[16px] font-semibold hover:text-teal-2">
						Practice history, XP and streaks
					</summary>
					<PracticeWeek history={practice} />

					{charts && (
						<section className="mt-6" data-testid="plan-charts" aria-label="This week">
							<h2 className="q-sh">Practice habits</h2>
							<div className="grid gap-3 sm:grid-cols-2">
								<WeekXpChart data={charts} className="sm:col-span-2" />
								<LevelProgress data={charts} className="!mt-0 self-start" />
								<StreakCalendar data={charts} />
								<StrandBars balance={charts.balance} className="sm:col-span-2" />
								<SourcesNote feature="plan" className="sm:col-span-2" />
							</div>
						</section>
					)}
				</details>
				<details className="mt-4 border-t border-border pt-3">
					<summary className="cursor-pointer py-2 text-[16px] font-semibold hover:text-teal-2">
						Goal, pace and study time
					</summary>
					<section className="mt-4" data-testid="plan-goal" aria-label="Your goal">
						<h2 className="q-sh">Your goal</h2>
						<p className="text-[28px] font-semibold leading-[1.15] tracking-[-0.022em] text-foreground">{goal.level}</p>
						{purposes && <p className="mt-1 text-base text-foreground first-letter:uppercase">For {purposes}</p>}
						<p className="mt-1 max-w-[60ch] text-sm text-ink-3">{LEVEL_CAN_DO[goal.level]}</p>
						<div className="q-acts" style={{ marginTop: 14 }}>
							<button
								type="button"
								onClick={() => settings.open("learner", "goals")}
								className="q-btn sec"
								data-testid="plan-change-goal"
							>
								Edit study goals
							</button>
							<Link href="/start?edit=1&check=1" className="q-btn sec" data-testid="plan-recheck">
								Re-check my level
							</Link>
						</div>
						<p className="mt-3 text-xs text-ink-3">
							{goal.placedAt
								? `Last check: ${goal.placedLevel ?? "—"} on ${goal.placedAt.slice(0, 10)}.`
								: "No level check yet. Guided hours are credited as you finish units."}
						</p>
					</section>

					<section className="mt-10" data-testid="plan-pace" aria-label="Your pace">
						<h2 className="q-sh">Your pace</h2>
						<p
							className="mt-2 text-3xl font-semibold tracking-[-0.028em] text-foreground"
							aria-live="polite"
							data-testid="plan-eta"
						>
							{target.days === 0
								? `${goal.level} is within reach now`
								: target.date
									? `${goal.level} around ${monthOf(target.date)}`
									: "Set some minutes to see a date"}
						</p>
						<p className="mt-1 min-h-5 text-sm text-ink-3" aria-live="polite">
							{hoursText(hoursDone)} of ~{topHours} guided hours done · {clock(minutes)} a day, {days}{" "}
							{days === 1 ? "day" : "days"} a week
						</p>
						{facts && (
							<p className="mt-2 text-sm font-semibold text-ink-2" data-testid="plan-gap">
								You planned {clock(minutes)} a day. The last {PACE_WINDOW_DAYS} days averaged{" "}
								{clock(Math.round(facts.paceMinutes))} a day.
							</p>
						)}

						<p className="mt-3 text-xs text-ink-3" data-testid="plan-real-pace">
							{paceKnown
								? paceDate
									? `At your real pace (${facts!.paceMinutes} min a day over the last two weeks): ${monthOf(paceDate)}.`
									: "At your real pace: no date yet."
								: `At your real pace: not enough data yet (${facts?.paceDays ?? 0} of the ${MIN_PACE_DAYS} study days it needs, out of the last ${PACE_WINDOW_DAYS}).`}
						</p>
					</section>

					{log && (
						<section className={CARD} data-testid="plan-log" aria-label="Totals">
							<h2 className={H2}>Totals</h2>
							<dl className="mt-3 grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-3">
								{[
									["Time studied", clock(log.minutes)],
									["Guided hours credited", hoursText(log.hours)],
									["Words you can recall", log.wordsKnown.toLocaleString("en-US")],
									["Days practiced", String(log.daysActive)],
									["Longest streak", `${log.longestStreak} ${log.longestStreak === 1 ? "day" : "days"}`],
									["Lessons", log.lessons.toLocaleString("en-US")],
									["Review answers", log.reviews.toLocaleString("en-US")],
									["Stories read", String(log.stories)],
									["Scenes said aloud", String(log.scenes)],
								].map(([label, value]) => (
									<div key={label}>
										<dt className="text-xs text-ink-3">{label}</dt>
										<dd className="q-num mt-0.5 text-xl font-semibold tracking-[-0.015em] text-foreground">{value}</dd>
									</div>
								))}
							</dl>
							<p className="mt-4 text-[12.5px] leading-relaxed text-ink-3" data-testid="plan-log-hours-note">
								Time studied is the time measured while you were active. Guided hours are the curriculum&apos;s own
								count: each level is worth a set number (A1 {GUIDED_HOURS.A1}, A2 {GUIDED_HOURS.A2}, B1{" "}
								{GUIDED_HOURS.B1}, B2 {GUIDED_HOURS.B2}), and each unit you finish adds its share. The two differ on
								purpose, so guided hours stay at 0 until your first unit is done.
							</p>
						</section>
					)}
				</details>
				{stamps && stamps.length > 0 && (
					<section id="stamps" className={cn(CARD, "scroll-mt-20")} data-testid="plan-stamps" aria-label="Stamp book">
						<h2 className={H2}>Stamp book</h2>
						<p className="mt-1 text-sm text-ink-3">
							Like the wooden stamps sold at mountain huts: one for each chapter and each level, and one for each thing
							done on the way. Most stamps mark something you can now do; a few count practice you did, such as reviews,
							listens and guided hours credited for finished units. None count minutes alone.
						</p>
						<StampBook stamps={stamps} className="mt-4" />
						<SourcesNote feature="habit" className="mt-5" />
					</section>
				)}

				<details className="mt-4 border-t border-border pt-3">
					<summary className="cursor-pointer py-2 text-[16px] font-semibold hover:text-teal-2">
						Level estimates and milestones
					</summary>
					<section className={CARD} data-testid="plan-hours" aria-label="Hours to each level">
						<div className="flex items-baseline justify-between gap-3">
							<h2 className={H2}>Guided hours to each level</h2>
							<button
								type="button"
								onClick={() => setHoursOpen(true)}
								className="inline-flex items-center text-xs text-ink-3 underline underline-offset-2 hover:text-ink-2 pointer-coarse:-my-2.5 pointer-coarse:min-h-11"
								data-testid="plan-hours-sheet"
							>
								How long does it take?
							</button>
						</div>
						<ol className="mt-3 flex flex-col gap-2.5">
							{dates.map((l) => {
								const done = Math.min(1, hoursDone / l.hours);
								const isGoal = l.level === goal.level;
								return (
									<li
										key={l.level}
										className="grid grid-cols-[2.25rem_1fr_auto] items-center gap-3"
										title={`${l.level}: about ${l.hours} guided hours from zero. ${l.days === 0 ? "Reached." : l.date ? `At this pace, around ${monthOf(l.date)}.` : ""}`}
									>
										<span className={cn("text-sm font-semibold", isGoal ? "text-foreground" : "text-ink-3")}>
											{l.level}
										</span>
										<span
											className="relative h-2 overflow-hidden rounded-full bg-well-2"
											style={{ width: `${Math.max(12, (l.hours / topHours) * 100)}%` }}
										>
											<span
												className={cn("absolute inset-y-0 left-0 rounded-full", "bg-teal")}
												style={{ width: `${done * 100}%` }}
											/>
										</span>
										<span className="q-num text-xs text-ink-3">
											{l.hours} h · {l.days === 0 ? "reached" : (monthOf(l.date) ?? "—")}
										</span>
									</li>
								);
							})}
						</ol>
						<p className="mt-3 text-xs text-ink-3">
							<FlagIcon className="mr-1 inline size-3 align-[-1px] text-teal" strokeWidth={1.6} />
							The filled part is the guided hours credited so far: {hoursText(hoursDone)} h.
						</p>
					</section>

					{milestones.length > 0 && (
						<section className={CARD} data-testid="plan-milestones" aria-label="When can I…?">
							<div className="flex items-baseline justify-between gap-3">
								<h2 className={H2}>When can I…?</h2>
								<Link
									href="/milestones"
									className="inline-flex items-center text-xs text-ink-3 underline underline-offset-2 hover:text-ink-2 pointer-coarse:-my-2.5 pointer-coarse:min-h-11"
									data-testid="plan-milestones-link"
								>
									See details or add your own
								</Link>
							</div>
							<Timeline items={milestones} paceKnown={paceKnown} />
						</section>
					)}
				</details>
				{weak.length > 0 && (
					<section
						className={cn(CARD, "[&>div]:mt-0 [&>div]:border-t-0 [&>div]:pt-0")}
						data-testid="plan-weak"
						aria-label="Your weak spots"
					>
						<WeakSpots weak={weak} />
					</section>
				)}

				<p className="mt-2 font-ui text-xs text-ink-3">
					Every task is built from published research.{" "}
					<Link
						href="/sources"
						className="underline decoration-line-2 underline-offset-[3px] hover:text-ink-2"
						data-testid="plan-sources-link"
					>
						See the sources
					</Link>
				</p>
			</main>
			<HoursSheet
				open={hoursOpen}
				onClose={() => setHoursOpen(false)}
				minutesPerDay={minutes}
				daysPerWeek={days}
				target={goal.level}
				hoursDone={hoursDone}
				languages={knownLanguages(goal)}
			/>
		</div>
	);
}
