"use client";

import { useEffect, useState } from "react";
import { QIcon, QPie } from "@/components/quiet/icon";
import { ProgressPanel } from "@/components/quiet/charts";
import { chartData } from "@/components/quiet/chart-data";
import { useSettingsDialog } from "@/components/settings/settings-context";
import type { Goal } from "@/components/daily-plan";
import type {
	AfterPlan,
	CurriculumState,
	DailyPlan as Plan,
	ExamSummary,
	MixupSummary,
	PlanTask,
	PracticeDay,
	Projection,
	ReturnRampView,
	StampState,
	StrandBalance,
	TrailLog,
	TrajectoryInput,
	UnitId,
	UnitKind,
	WeakSpotSummary,
} from "@/src/core";
import { useActiveLanguage } from "@/components/speech";

export interface UnitSummary {
	id: UnitId;
	title: string;
	tagline: string;
	glyph: string;
	kind?: UnitKind;
	slovakTerm?: string;
	lessons: number;
	reps: number;
	level: number;
	progress: number;
	done: boolean;
	accuracy: number | null;
}

export interface Summary {
	xp: number;
	level: { level: number; into: number; span: number };
	todayXp: number;
	dailyGoal: number;
	streak: { days: number; restUsed: boolean; activeToday: boolean };
	week: Array<{ day: string; xp: number }>;
	units: UnitSummary[];
	next: UnitId;
	bestBlitz: number;
	review: { due: number; newLeft: number; total: number; available: boolean };
	curriculum: CurriculumState;
	plan: Plan;
	returnRamp?: ReturnRampView | null;
	recallToday?: import("@/src/core").TargetLadderWarmupWord[];
	recallTomorrow?: number;
	afterPlan?: AfterPlan;
	goal: Goal;
	projection: Projection;
	balance?: StrandBalance;
	trajectory?: TrajectoryInput;
	practice?: PracticeDay[];
	weakSpots?: WeakSpotSummary[];
	mixups?: MixupSummary[];
	exams?: Record<string, ExamSummary>;
	pace?: { goalMinutes: number; plannedMinutes: number; logged: number; windowDays: number; dailyAverage: number };
	backlog?: number;
	todayMinutes?: number;
	wordsKnown?: number;
	stamps?: { all: StampState[]; earned: number; total: number; recent: StampState[]; next: StampState[] };
	log?: TrailLog;
}

export function greeting(now = new Date()): string {
	const h = now.getHours();
	if (h < 10) return "Good morning";
	if (h < 18) return "Good afternoon";
	return "Good evening";
}

const TASK_LABEL: Record<PlanTask["id"], string> = {
	review: "Review",
	listen: "Listen",
	lesson: "Lesson",
	strengthen: "Weak spot",
	blitz: "Blitz",
	words: "Words",
	read: "Read",
	watch: "Media",
	speak: "Speak",
	fluency: "Speed",
};

export function taskLabel(t: PlanTask): string {
	return t.via === "tutor" ? "Tutor" : TASK_LABEL[t.id];
}

export function words(t: PlanTask): { primary: string; kind: string; rest?: string } {
	const m = t.title.match(/^(Grammar|Words|With the tutor|Tutor|Goal|Lesson):\s*(.*?)(?:\s·\s(.+))?$/);
	if (m) return { primary: m[2]!, kind: `${taskLabel(t)}${m[3] ? ` · ${m[3]}` : ""}`, rest: t.line };
	if (t.title === TASK_LABEL[t.id] || t.title === taskLabel(t)) {
		const [first, ...more] = t.line.split(" — ");
		return { primary: first!, kind: taskLabel(t), rest: more.join(" — ") || undefined };
	}
	return { primary: t.title, kind: taskLabel(t), rest: t.line };
}

export function useDaySummary(initial: Summary | null = null) {
	const [s, setS] = useState<Summary | null>(initial);
	const [failed, setFailed] = useState(false);
	const load = () => {
		void fetch(`/api/progress?tz=${new Date().getTimezoneOffset()}`)
			.then((r) => {
				if (!r.ok) throw new Error(String(r.status));
				return r.json() as Promise<Summary>;
			})
			.then((x) => {
				setS(x);
				setFailed(false);
			})
			.catch(() => setFailed(true));
	};
	useEffect(() => {
		if (!initial) load();
	}, [initial]);
	return { s, failed, load };
}
export function todayDate(): string {
	return new Date().toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" });
}

export function DayRail({ s, overview }: { s: Summary | null; overview?: React.ReactNode }) {
	const settings = useSettingsDialog();
	const lang = useActiveLanguage();
	const date = todayDate();
	return (
		<div className={overview ? "hidden min-h-0 @min-[60rem]:block" : "hidden min-h-0 @6xl:block"}>
			<aside className="q-rail h-full" aria-label="Your progress">
				<div className="q-rail-in overflow-y-auto">
					{overview ?? (
						<>
							<div className="q-brand">
								<span className="q-mark">
									<QPie frac={0.7} size={14} className="mk" />
								</span>
								<b>Lanna</b>
								<small>{lang?.english}</small>
								<button type="button" className="gear" aria-label="Settings" onClick={() => settings.open()}>
									<QIcon name="gear" className="size-4" />
								</button>
							</div>

							<div className="q-r-today">
								<h2>Progress</h2>
								<p className="first-letter:uppercase" lang={lang?.code}>
									{date}
								</p>
							</div>
						</>
					)}
					<div className={overview ? "" : "mt-3"}>
						{s ? (
							<ProgressPanel data={chartData(s)} />
						) : (
							<div className="q-well h-64 animate-pulse" aria-hidden="true" />
						)}
					</div>

					{s?.projection && (
						<div className="q-goal mt-4" data-testid="goal-line">
							<QIcon name="flag" />
							<p data-testid="goal-plan">{goalLine(s)}</p>
						</div>
					)}
					{s?.returnRamp && (
						<p className="mt-3 text-[12.5px] leading-snug text-ink-3" data-testid="rail-return-ramp">
							{s.returnRamp.adjustment === "held"
								? "You chose to repeat this step next time."
								: s.returnRamp.todayDone
									? "Today’s step is done."
									: `Step ${s.returnRamp.day} of ${s.returnRamp.totalDays} · Aim for ${s.returnRamp.todayMinutes} min today.`}
						</p>
					)}
				</div>
			</aside>
		</div>
	);
}

function goalLine(s: Summary): React.ReactNode {
	const level = s.goal.level;
	const iso = s.projection.etaPace ?? s.projection.etaPlanned;
	const when = iso ? new Date(`${iso}T12:00:00`).toLocaleDateString("en-GB", { month: "long", year: "numeric" }) : null;
	const avg = s.pace?.dailyAverage;
	return (
		<>
			<b>{level}</b>
			{when ? (
				<>
					{" "}
					by about <b>{when}</b> at {s.projection.etaPace ? "this" : "the planned"} pace.
				</>
			) : (
				" is your goal."
			)}
			{avg !== undefined && s.pace && (
				<>
					{" "}
					You average {avg} of {s.pace.goalMinutes} min a day over the last {s.pace.windowDays} days.
				</>
			)}
		</>
	);
}
