"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { HistoryIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { QIcon, QPie } from "@/components/quiet/icon";
import { CapLabel } from "@/components/ui/cap-label";
import { ChapterProgress } from "@/components/chapter-progress";
import { PracticeWeek } from "@/components/practice-week";
import { ProgressPanel } from "@/components/quiet/charts";
import { chartData } from "@/components/quiet/chart-data";
import { EntryRow } from "@/components/log/day-log-view";
import type { DayLog } from "@/src/core";
import { DayRail, greeting, todayDate, taskLabel, words, type Summary } from "@/components/quiet/day-rail";
import { taskIcon } from "@/components/quiet/task-icons";
import { SidebarToggle } from "@/components/sidebar";
import { useStrongKeyless, useZeroKeys } from "@/components/setup-cta";
import { useSettingsDialog } from "@/components/settings/settings-context";
import { startTutorChat } from "@/components/lesson/tutor";
import { switchLanguage } from "@/components/switch-language";
import { curriculumUnit, tutorUnitPrompt, weakSpotGroups } from "@/src/core";
import type {
	AfterPlan,
	DatedSceneView,
	DayLanguage,
	LanguageDay,
	LineState,
	PlanTask,
	StageView,
	UnitState,
} from "@/src/core";
import { TodayLineRow } from "@/components/today-line-row";
import { shownDay, useHiddenLanguages } from "@/components/hidden-languages";
import { WhereYouAre } from "@/components/where-you-are";
import { OutsideListening, type OutsideListeningState } from "@/components/outside-listening";
import { useActiveLanguage } from "@/components/speech";
import { choosable, DayPath, type PlanStep as Step } from "@/components/day-path";
import { InlineWarmupCheck } from "./target-ladder";
import { ReturnRampCard } from "@/components/return-ramp-card";

const SetupDialog = dynamic(() => import("@/components/setup-dialog").then((module) => module.SetupDialog), {
	ssr: false,
});
const DaySplit = dynamic(() => import("@/components/day-split").then((module) => module.DaySplit), {
	ssr: false,
});
const ChooseVideo = dynamic(() => import("@/components/watch/choose-video").then((module) => module.ChooseVideo), {
	ssr: false,
});

const SETUP_MINUTES = 5;

function bare(title: string): string {
	return title.replace(/^(Grammar|Words|Tutor|Goal):\s*/, "");
}

export function Today({
	initialConfigured,
	initialSummary = null,
	initialDay = null,
	initialLine = null,
	initialStage = null,
	initialDated = null,
	initialDayLog = null,
	initialOutside = null,
}: {
	initialConfigured: boolean;
	initialSummary?: Summary | null;
	initialDay?: LanguageDay | null;
	initialLine?: LineState | null;
	initialStage?: StageView | null;
	initialDated?: { next: DatedSceneView | null; awaitingOutcome: DatedSceneView[] } | null;
	initialDayLog?: DayLog | null;
	initialOutside?: OutsideListeningState | null;
}) {
	const lang = useActiveLanguage();
	const router = useRouter();
	const line = initialLine;
	const stage = initialStage;
	const dated = initialDated;
	const soonest = dated?.awaitingOutcome[0] ?? dated?.next ?? null;
	const [s, setS] = useState<Summary | null>(initialSummary);
	const [loadedDay, setDay] = useState<LanguageDay | null>(initialDay);
	const hiddenLanguages = useHiddenLanguages();
	const day = loadedDay && shownDay(loadedDay, hiddenLanguages);
	const [splitting, setSplitting] = useState(false);
	const [switchNote, setSwitchNote] = useState<string | null>(null);
	const [failed, setFailed] = useState(false);
	const [dayLog, setDayLog] = useState<DayLog | null>(initialDayLog);
	const [configured, setConfigured] = useState(initialConfigured);
	const [setupOpen, setSetupOpen] = useState(false);
	const [pending, setPending] = useState<null | (() => Promise<void>)>(null);
	const [busy, setBusy] = useState(false);
	const [rampBusy, setRampBusy] = useState(false);
	const [tutorError, setTutorError] = useState<string | null>(null);
	const [choosingVideo, setChoosingVideo] = useState(false);
	const zeroKeys = useZeroKeys();
	const strongKeyless = useStrongKeyless();
	const settings = useSettingsDialog();
	const keyless = !configured || zeroKeys || strongKeyless;

	const closeChooser = useCallback(() => setChoosingVideo(false), []);
	const load = useCallback(() => {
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
		void fetch(`/api/day?tz=${new Date().getTimezoneOffset()}`)
			.then((r) => (r.ok ? (r.json() as Promise<LanguageDay>) : null))
			.then((x) => x && setDay(x))
			.catch(() => {});
		void fetch(`/api/daylog?tz=${new Date().getTimezoneOffset()}`)
			.then((r) => (r.ok ? (r.json() as Promise<DayLog>) : null))
			.then((x) => x && setDayLog(x))
			.catch(() => {});
	}, []);

	useEffect(() => {
		if (!initialSummary || !initialDay) load();
		else if (!initialDayLog) {
			void fetch(`/api/daylog?tz=${new Date().getTimezoneOffset()}`)
				.then((response) => (response.ok ? (response.json() as Promise<DayLog>) : null))
				.then((data) => data && setDayLog(data))
				.catch(() => {});
		}
	}, [load, initialSummary, initialDay, initialDayLog]);

	const hidden = (t: PlanTask) => t.via === "tutor" && keyless && !t.done;
	const tasks = (s?.plan.tasks ?? []).filter((t) => !hidden(t));
	const multi = (day?.languages.length ?? 0) > 1;
	const groups = multi
		? day!.languages.map((lang) => {
				const own = lang.running ? tasks : lang.tasks.filter((t) => !hidden(t));
				const steps: Step[] = lang.setUp
					? own.map((t) => ({ key: `${lang.id}:${t.id}`, lang, task: t, minutes: t.minutes, done: t.done }))
					: [{ key: `${lang.id}:setup`, lang, task: null, minutes: SETUP_MINUTES, done: false }];
				return { lang, steps };
			})
		: null;
	const steps: Step[] = groups
		? groups.flatMap((g) => g.steps)
		: tasks.map((t) => ({ key: t.id, lang: null, task: t, minutes: t.minutes, done: t.done }));
	const up = steps.find((x) => !x.done) ?? null;
	const enterable = s ? (up ? !up.task || Boolean(up.task.href) : true) : false;
	const lessonUpNext =
		steps.find((x) => !x.done && (!x.lang || x.lang.running) && x.task?.href?.startsWith("/lesson?unit="))?.task
			?.href ?? null;
	useEffect(() => {
		if (!lessonUpNext) return;
		const timer = window.setTimeout(() => {
			void fetch(`/api${lessonUpNext}&warm`).catch(() => {});
		}, 800);
		return () => window.clearTimeout(timer);
	}, [lessonUpNext]);
	useEffect(() => {
		const onKey = (e: KeyboardEvent) => {
			if (e.key !== "Enter" || !enterable || !s || setupOpen || choosingVideo) return;
			if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
			const t = e.target as HTMLElement | null;
			if (
				t &&
				(t.tagName === "INPUT" ||
					t.tagName === "TEXTAREA" ||
					t.tagName === "BUTTON" ||
					t.tagName === "A" ||
					t.isContentEditable ||
					t.getAttribute("role") === "button")
			)
				return;
			e.preventDefault();
			if (up) start(up);
			else router.push(s.afterPlan?.step.href ?? `/lesson?unit=${s.next}`);
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	});

	const runTutor = (run: () => Promise<void>) => {
		setTutorError(null);
		setBusy(true);
		void run().catch((error: unknown) => {
			setTutorError(error instanceof Error ? error.message : "Couldn't open the tutor. Try again.");
			setBusy(false);
		});
	};

	const withTutor = (run: () => Promise<void>) => {
		if (keyless) {
			setPending(() => run);
			setSetupOpen(true);
			return;
		}
		runTutor(run);
	};

	const tutorUnit = (u: UnitState) => {
		const unit = curriculumUnit(u.id);
		if (!unit) return;
		withTutor(() =>
			startTutorChat(router, {
				title: unit.title,
				prompt: tutorUnitPrompt(unit),
				activity: "tutor",
				unit: unit.id,
			}),
		);
	};
	const speak = (task: PlanTask) => {
		if (task.via === "tutor" && task.unit) {
			const u = (s?.curriculum.chapters ?? []).flatMap((c) => c.units).find((x) => x.id === task.unit);
			if (u) tutorUnit(u);
		} else if (task.via === "speak")
			router.push(task.href ?? (task.unit ? `/speak/tutor?scene=${task.unit}` : "/speak"));
	};
	const open = (t: PlanTask) => {
		if (t.href) router.push(t.href);
		else if (!(t.via === "tutor" && keyless)) speak(t);
		else settings.open("keys");
	};
	function start(x: Step) {
		if (x.lang && !x.lang.running) {
			setBusy(true);
			setSwitchNote(null);
			void switchLanguage(x.lang.id, x.lang.english, x.task ? (x.task.href ?? "/") : "/start").catch((err: unknown) => {
				setSwitchNote(err instanceof Error ? err.message : String(err));
				setBusy(false);
			});
			return;
		}
		if (x.task) open(x.task);
		else router.push("/start");
	}

	const done = steps.filter((x) => x.done).length;
	const total = steps.length;
	const left = steps.filter((x) => !x.done).reduce((n, x) => n + x.minutes, 0);
	const [recalling, setRecalling] = useState(false);
	const [practiceError, setPracticeError] = useState(false);
	const adjustPractice = useCallback(
		(action: "dismiss" | "advance" | "repeat" | "recall") => {
			setPracticeError(false);
			setRampBusy(true);
			void fetch(`/api/progress?tz=${new Date().getTimezoneOffset()}`, {
				method: "PUT",
				headers: { "content-type": "application/json" },
				body: JSON.stringify({ returnRamp: action }),
			})
				.then((response) => (response.ok ? (response.json() as Promise<Summary>) : null))
				.then((next) => {
					if (!next) throw Error();
					if (action === "recall") setRecalling(false);
					setS(next);
					load();
				})
				.catch(() => setPracticeError(true))
				.finally(() => setRampBusy(false));
		},
		[load],
	);

	const renderNext = (x: Step) => {
		const elsewhere = x.lang && !x.lang.running ? x.lang : null;
		const isBaselineReview = Boolean(s?.returnRamp?.day === 1 && x.task?.id === "review" && !elsewhere);
		return x.task ? (
			<UpNext
				task={x.task}
				busy={busy}
				baselineReview={isBaselineReview}
				enterable={enterable}
				onOpen={() => start(x)}
				onChooseVideo={choosable(x) ? () => setChoosingVideo(true) : undefined}
				meta={elsewhere ? `Opens in ${elsewhere.english}.` : x.task.id === "review" && s ? reviewMeta(s) : null}
			/>
		) : (
			<SetupNext lang={x.lang!} busy={busy} onOpen={() => start(x)} />
		);
	};
	const watchTask = tasks.find((t) => t.id === "watch") ?? null;
	const date = todayDate();
	const chapter = s?.curriculum.chapters.find((chapter) => chapter.id === s.curriculum.current);
	const practiced = multi ? day!.practiced : (s?.todayMinutes ?? 0);
	const goal = multi
		? day!.languages.reduce((n, language) => n + (language.ramp?.todayMinutes ?? language.minutes), 0)
		: (s?.returnRamp?.todayMinutes ?? s?.goal.minutesPerDay ?? 0);
	const today = s?.practice?.at(-1);
	const recalled = today && today.recalled > 0 ? today : null;
	const title = multi ? "Today’s plan" : `${lang?.english ?? "Practice"} today`;
	const recallHeadline = recalled && !multi && Boolean(up);
	const streak = s?.streak.days ?? 0;

	const weakGroups = weakSpotGroups(s?.weakSpots ?? []);
	const openMixups = (s?.mixups ?? []).filter((m) => m.status === "active");

	return (
		<div className="@container h-dvh" data-own-scroll data-testid="today">
			<div className="grid h-full grid-cols-[minmax(0,1fr)] grid-rows-[auto_minmax(0,1fr)] @6xl:grid-cols-[minmax(0,1fr)_376px] @6xl:grid-rows-1">
				<header
					className="lanna-drag lanna-wco-gutter relative z-[2] flex h-[60px] items-center gap-2.5 bg-background px-4 shadow-[inset_0_-1px_0_var(--q-line)] @6xl:hidden"
					data-testid="today-topbar"
				>
					<SidebarToggle />
					<QPie frac={goal > 0 ? practiced / goal : 0} size={28} />
					<div className="min-w-0 flex-1 text-[14px] font-semibold">
						{practiced} <span className="font-normal text-ink-2">/ {goal} min today</span>
					</div>
					<Link
						href="/progress"
						className="inline-flex min-h-11 items-center gap-1 text-[13px] font-[550] text-teal-2 hover:underline"
					>
						<CapLabel>Progress</CapLabel>
						<QIcon name="chev" />
					</Link>
				</header>

				<main className="flex min-h-0 flex-col">
					<div className="min-h-0 flex-1 overflow-y-auto [scrollbar-gutter:stable] px-4 pt-4 @6xl:px-0 @6xl:pt-8">
						<div className="mx-auto w-full max-w-[720px] pb-8">
							<header className="q-rise">
								<div className="q-date flex items-center justify-between gap-2">
									<span>{date}</span>
									<span className="ml-auto hidden @6xl:inline">
										{practiced} / {goal} min today
									</span>
									{streak > 0 && <span>{streak}-day streak</span>}
								</div>
								<h1 className="q-hello @max-6xl:!text-[29px]">
									{!s ? (
										greeting()
									) : !up ? (
										"Plan complete"
									) : recallHeadline ? (
										<>
											<em>
												{recalled.recalled} of {recalled.attempts}
											</em>{" "}
											from memory
										</>
									) : (
										title
									)}
								</h1>
								{recalled && (
									<p className="mt-1 text-[14px] leading-5 text-ink-2">
										{recallHeadline
											? `${lang?.english ?? "Review"} · First try without hints, at least 24 hours since your last review of each card.`
											: `${lang?.english ?? "Review"} · You recalled ${recalled.recalled} of ${recalled.attempts} cards without help after at least a day.`}
									</p>
								)}
								{s && total > 0 && (
									<div className="mt-3" data-testid="plan-summary">
										<div className="flex items-center justify-between gap-2 text-[14px] text-ink-2">
											<span>
												{done} of {total} tasks done{multi ? ` · ${day!.languages.length} languages` : ""}
											</span>
											<span>{left ? `About ${left} min left` : `${practiced} min logged`}</span>
										</div>
										<div className="mt-2 flex gap-1.5" aria-hidden="true">
											{steps.map((step, index) => (
												<span
													key={step.key}
													className={cn("h-1.5 flex-1 rounded-full", index < done ? "bg-teal" : "bg-well-2")}
												/>
											))}
										</div>
									</div>
								)}
							</header>

							{failed && (
								<p className="mt-6 rounded-lg bg-miss-soft px-4 py-3 text-[14px] text-foreground" role="alert">
									Unable to load your progress. Check that Lanna is still running, then{" "}
									<button type="button" className="font-[550] underline underline-offset-2" onClick={load}>
										try again
									</button>
									.
								</p>
							)}

							<section
								className="mt-6 q-rise @max-6xl:mt-5"
								style={{ animationDelay: "20ms" }}
								data-testid="daily-plan"
								aria-label="Today's plan"
							>
								<h2 className="q-sh">
									<QIcon name="arrow" />
									{up ? "Up next" : "Today’s tasks"}
									{multi && (
										<button
											type="button"
											onClick={() => setSplitting((v) => !v)}
											aria-expanded={splitting}
											data-testid="day-split-open"
											className="lanna-press order-3 -my-1 inline-flex h-7 items-center rounded-md bg-well px-2.5 text-[12.5px] font-[550] text-ink-2 hover:bg-well-2 hover:text-foreground pointer-coarse:h-11"
										>
											Split the day
										</button>
									)}
								</h2>
								{multi && splitting && (
									<DaySplit
										day={day!}
										onCancel={() => setSplitting(false)}
										onSaved={(next) => {
											setDay(next);
											setSplitting(false);
											load();
										}}
									/>
								)}
								{switchNote && (
									<p
										className="mb-3 rounded-lg bg-miss-soft px-4 py-3 text-[14px] text-foreground"
										role="alert"
										data-testid="switch-note"
									>
										{switchNote}
									</p>
								)}
								{tutorError && (
									<p
										className="mb-3 rounded-lg bg-miss-soft px-4 py-3 text-[14px] text-foreground"
										role="alert"
										data-testid="tutor-error"
									>
										{tutorError}
									</p>
								)}
								{!s && <PlanSkeleton />}
								{s?.returnRamp && (
									<ReturnRampCard
										ramp={s.returnRamp}
										busy={rampBusy}
										onDismiss={() => adjustPractice("dismiss")}
										onAdjust={adjustPractice}
									/>
								)}
								{practiceError && <p role="alert">Couldn’t save that change. Try again.</p>}
								{s?.recallToday?.length ? (
									<section className="q-card mb-4 px-4 py-3">
										<h3 className="font-semibold">Yesterday’s sentences</h3>
										{recalling ? (
											<InlineWarmupCheck
												words={s.recallToday}
												busy={rampBusy}
												onCancel={() => setRecalling(false)}
												onFinish={() => adjustPractice("recall")}
											/>
										) : (
											<button type="button" className="q-btn ghost" onClick={() => setRecalling(true)}>
												Try {s.recallToday.length} again without hints
											</button>
										)}
									</section>
								) : null}
								{s && !up && (
									<AllDone minutes={practiced} goal={goal} next={s.next} after={s.afterPlan} className="mb-3" />
								)}
								{s && total > 0 && (
									<DayPath
										groups={groups}
										steps={steps}
										up={up}
										busy={busy}
										onStart={start}
										renderNext={renderNext}
										onChooseVideo={() => setChoosingVideo(true)}
									/>
								)}
							</section>

							{choosingVideo && (
								<ChooseVideo
									current={watchTask?.href ? new URLSearchParams(watchTask.href.split("?")[1]).get("id") : null}
									onClose={closeChooser}
									onChosen={(id) => router.push(`/watch?id=${id}`)}
								/>
							)}

							{chapter && <ChapterProgress chapter={chapter} />}
							{line && (
								<div className="mt-4 q-rise" data-testid="today-line">
									<TodayLineRow line={line} />
								</div>
							)}
							{s?.practice && <PracticeWeek history={s.practice} overview />}
							<WhereYouAre stage={stage} scene={soonest} />

							{s && (
								<section
									className="mt-6 q-rise @max-6xl:mt-5"
									style={{ animationDelay: "40ms" }}
									data-testid="today-so-far"
									aria-label="Today so far"
								>
									<h2 className="q-sh">
										<QIcon name="check" />
										Today so far
										<Link
											href="/log"
											data-testid="open-log"
											className="lanna-press order-3 -my-1 inline-flex h-7 items-center gap-1.5 rounded-md bg-well px-2.5 text-[12.5px] font-[550] text-ink-2 hover:bg-well-2 hover:text-foreground pointer-coarse:-my-2.5 pointer-coarse:h-11"
										>
											<HistoryIcon className="size-3.5" strokeWidth={1.8} aria-hidden="true" />
											<CapLabel>Open the log</CapLabel>
										</Link>
									</h2>
									{dayLog && dayLog.entries.length > 0 ? (
										<ol className="divide-y divide-[var(--q-line)]">
											{dayLog.entries.slice(-4).map((e) => (
												<EntryRow key={`${e.at}-${e.kind}-${e.title}`} e={e} />
											))}
										</ol>
									) : (
										<p className="text-[14px] text-ink-3">
											{dayLog ? "Nothing finished yet today. Each finished task shows here with its time." : "\u00a0"}
										</p>
									)}
								</section>
							)}

							{s && <OutsideListening initialState={initialOutside} />}

							{weakGroups.length > 0 && (
								<section
									className="mt-6 q-rise @max-6xl:mt-5"
									style={{ animationDelay: "55ms" }}
									data-testid="weak-spots"
								>
									<h2 className="q-sh">
										<QIcon name="chart" />
										From your answers
									</h2>
									<p className="q-line">
										Your weakest unit right now is the <b className="q-sk">{bare(weakGroups[0]!.title)}</b>.
									</p>
									{(weakGroups.length > 1 || openMixups.length > 0) && (
										<p className="q-sub">
											{weakGroups.length > 1 && (
												<>
													Also weak:{" "}
													{weakGroups.slice(1, 3).map((g, i) => (
														<span key={g.id}>
															{i > 0 && ", "}
															<b>{bare(g.title)}</b>
														</span>
													))}
													.{" "}
												</>
											)}
											{openMixups.length > 0 && (
												<span data-testid="mixups">
													You mix up{" "}
													{openMixups.slice(0, 3).map((m, i, arr) => (
														<span key={m.key}>
															{i > 0 && (i === arr.length - 1 ? " and " : ", ")}
															<span className="q-pair" lang={lang?.code}>
																{m.words[0]}
																<s>/</s>
																{m.words[1]}
															</span>
														</span>
													))}
													.
												</span>
											)}
										</p>
									)}
									<div className="q-acts @max-xl:[&_.q-btn]:h-10" style={{ marginTop: 16 }}>
										<Link
											href={`/lesson?unit=${weakGroups[0]!.unit}`}
											className="q-btn sec t"
											data-testid={`weak-spot-${weakGroups[0]!.id}`}
										>
											<QIcon name="grammar" />
											<span className="@max-xl:hidden">Lesson on the {bare(weakGroups[0]!.title)}</span>
											<span className="@xl:hidden">
												{bare(weakGroups[0]!.title).replace(/^./, (c) => c.toUpperCase())} lesson
											</span>
										</Link>
										{openMixups.length > 0 && (
											<Link href="/lesson?mode=mixups" className="q-btn sec" data-testid="mixups-practice">
												<QIcon name="mix" />
												<span>
													Mix-ups<span className="@max-xl:hidden"> lesson</span>
												</span>
											</Link>
										)}
										<Link href="/mistakes" className="q-btn ghost @max-xl:hidden">
											Open Mistakes <QIcon name="chev" />
										</Link>
									</div>
								</section>
							)}

							{s && (
								<section className="mt-6 q-rise @6xl:hidden" style={{ animationDelay: "60ms" }} data-testid="week-card">
									<h2 className="q-sh">
										<QPie frac={s.level.span > 0 ? s.level.into / s.level.span : 0} size={14} />
										Your progress
									</h2>
									<ProgressPanel data={chartData(s)} />
								</section>
							)}
						</div>
					</div>
				</main>

				<DayRail s={s} />
			</div>

			{setupOpen && (
				<SetupDialog
					open={setupOpen}
					onClose={() => setSetupOpen(false)}
					onDone={() => {
						setConfigured(true);
						setSetupOpen(false);
						const run = pending;
						setPending(null);
						if (run) runTutor(run);
					}}
				/>
			)}
		</div>
	);
}

function SetupNext({ lang, busy, onOpen }: { lang: DayLanguage; busy: boolean; onOpen: () => void }) {
	return (
		<article className="q-card" data-testid={`plan-next-setup-${lang.id}`}>
			<div className="q-card-head">
				<QIcon name="flag" />
				Setup
				<span className="mins q-num">{SETUP_MINUTES} min</span>
			</div>
			<div className="q-rv-body @max-xl:block">
				<div className="min-w-0">
					<h3 className="@max-xl:text-[19px]">Set up {lang.english}</h3>
					<p className="q-rv-tease" style={{ fontSize: 15 }}>
						Why you are learning it, what you already know, your pace and a short level check. Opens in {lang.english}.
					</p>
				</div>
				<button
					type="button"
					className="q-btn primary @max-xl:mt-3.5 @max-xl:h-11 @max-xl:w-full @max-xl:text-[15px]"
					onClick={onOpen}
					disabled={busy}
				>
					Start · {SETUP_MINUTES} min
					<kbd className="q-kbd pointer-coarse:hidden">
						<QIcon name="enter" />
					</kbd>
				</button>
			</div>
		</article>
	);
}

function PlanSkeleton() {
	return (
		<div className="flex flex-col gap-2" aria-busy="true" aria-label="Loading today's plan">
			<div className="q-card h-[150px] animate-pulse" />
			{[0, 1, 2].map((i) => (
				<div key={i} className="h-11 animate-pulse rounded-[10px] bg-well" />
			))}
		</div>
	);
}

function UpNext({
	task,
	busy,
	baselineReview = false,
	enterable,
	onOpen,
	onChooseVideo,
	meta,
}: {
	task: PlanTask;
	busy: boolean;
	baselineReview?: boolean;
	enterable: boolean;
	onOpen: () => void;
	onChooseVideo?: () => void;
	meta: React.ReactNode;
}) {
	const w = words(task);
	return (
		<article className="q-card" data-testid={`plan-next-${task.id}`}>
			<div className="q-card-head">
				<QIcon name={taskIcon(task)} />
				{baselineReview ? "Review · baseline" : taskLabel(task)}
				<span className="mins q-num">{task.minutes} min</span>
			</div>
			<div className="q-rv-body @max-xl:block">
				<div className="min-w-0">
					<h3 className="@max-xl:text-[19px]">{w.primary}</h3>
					{w.rest && (
						<p className="q-rv-tease" style={{ fontSize: 15 }}>
							{task.from
								? `Left over from ${new Date(`${task.from}T12:00:00`).toLocaleDateString("en-GB", { weekday: "long" })}. ${w.rest.charAt(0).toUpperCase()}${w.rest.slice(1)}`
								: w.rest}
						</p>
					)}
					{task.reason && <p className="q-rv-meta">{task.reason}</p>}
					{meta && <p className="q-rv-meta">{meta}</p>}
					{onChooseVideo && (
						<p className="q-rv-meta">
							<button
								type="button"
								onClick={onChooseVideo}
								aria-haspopup="dialog"
								data-testid="plan-choose-video"
								className="font-[550] text-ink-2 underline decoration-[var(--q-dash)] underline-offset-2 hover:text-foreground"
							>
								Pick another video
							</button>
						</p>
					)}
				</div>
				<button
					type="button"
					className="q-btn primary @max-xl:mt-3.5 @max-xl:h-11 @max-xl:w-full @max-xl:text-[15px]"
					onClick={onOpen}
					disabled={busy}
				>
					Start · {task.minutes} min
					{enterable && (
						<kbd className="q-kbd pointer-coarse:hidden">
							<QIcon name="enter" />
						</kbd>
					)}
				</button>
			</div>
		</article>
	);
}

function reviewMeta(s: Summary): React.ReactNode {
	if (s.returnRamp?.day === 1 && s.review.due > 8) {
		return <>Start with 8 of {s.review.due} due cards. The rest can wait until tomorrow.</>;
	}
	if (s.review.due === 0) return "Try typing each answer before looking at the choices.";
	return "Try each card from memory before asking for a hint.";
}

function AllDone({
	minutes,
	goal,
	next,
	after,
	className,
}: {
	minutes: number;
	goal: number;
	next: string;
	after?: AfterPlan;
	className?: string;
}) {
	const step = after?.step;
	return (
		<article className={cn("q-card", className)} data-testid="plan-complete">
			<div className="q-rv-body @max-xl:block">
				<div className="min-w-0">
					<h3 className="@max-xl:text-[19px]">You can stop here.</h3>
					<p className="q-rv-tease" style={{ fontSize: 15 }}>
						You logged {minutes} of your {goal} min goal.
						{step && minutes < goal ? " If you have time, try listening next." : ""}
					</p>
					{step && (
						<p className="q-rv-meta" data-testid="after-plan">
							<b>{step.title}</b> · {step.minutes} min. {step.line}.
						</p>
					)}
					{step && (
						<div className="q-acts" style={{ marginTop: 12 }}>
							{after?.find && (
								<Link href={after.find} className="q-btn sec" data-testid="after-plan-find">
									Find a video at your level
								</Link>
							)}
							<Link href={`/lesson?unit=${next}`} className="q-btn ghost" data-testid="plan-one-more">
								One more lesson
							</Link>
						</div>
					)}
				</div>
				{step ? (
					<Link
						href={step.href}
						className="q-btn primary @max-xl:mt-3.5 @max-xl:h-11 @max-xl:w-full @max-xl:text-[15px]"
						data-testid="after-plan-start"
					>
						Start · {step.minutes} min
						<kbd className="q-kbd pointer-coarse:hidden">
							<QIcon name="enter" />
						</kbd>
					</Link>
				) : (
					<Link href={`/lesson?unit=${next}`} className="q-btn sec" data-testid="plan-one-more">
						One more lesson
					</Link>
				)}
			</div>
		</article>
	);
}
