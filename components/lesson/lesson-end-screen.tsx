"use client";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { FlagIcon, Volume2Icon } from "lucide-react";
import { cn } from "@/lib/utils";
import { CapLabel } from "@/components/ui/cap-label";
import { PRIMARY, QUIET, SECONDARY } from "@/components/ui/learn-buttons";
import { speak } from "@/components/speech";
import { QIcon, QPie } from "@/components/quiet/icon";
import {
	ACTIVE_TIME_HOW,
	endEnterBlocked,
	EnterHint,
	NotSaved,
	PracticeTime,
	Pulse,
	Stat,
	Stats,
	TaskEnd,
} from "@/components/task-frame";
import { type Recorded } from "@/components/lesson/outbox";
import { StampDisc } from "@/components/stamp";
import {
	bareUnitTitle,
	computeFlowNudge,
	computeLessonMastery,
	LESSONS_TO_COMPLETE,
	unitDone,
	unitInfo,
	type LessonFocus,
	type LessonScore,
	type StampState,
	type UnitId,
	type UnitStage,
	lessonLanguage,
	cheersFor,
	type CheerKey,
} from "@/src/core";
import { SourcesNote } from "@/components/sources/sources-note";
import { type Mode, type Rep, firstTry, Mark } from "./lesson-shared";

// ─── End screen ─────────────────────────────────────────────────────────────

function nextLessonLabel(
	mode: Mode,
	focus: LessonFocus | undefined,
	unit: UnitId,
	nextUnit: { id: string; title: string } | null,
	warmup?: boolean,
): string {
	if (mode === "blitz") return "Go again";
	if (focus) return "Another round · 3 min";
	if (warmup) return "Full lesson · 3 min";
	if (nextUnit && nextUnit.id !== unit) return `Next: ${bareUnitTitle(nextUnit.title)} · 3 min`;
	return "Next lesson · 3 min";
}

export function EndScreen({
	mode,
	focus,
	unit,
	stage,
	warmup = false,
	reps,
	score,
	practiceMs,
	recorded,
	failed,
	onAgain,
	onNext,
	retrying,
	onRetrySave,
}: {
	mode: Mode;
	focus?: LessonFocus;
	unit: UnitId;
	stage?: UnitStage;
	warmup?: boolean;
	reps: Rep[];
	score: LessonScore;
	practiceMs: number | null;
	recorded: Recorded | null;
	failed: boolean;
	onAgain: () => void;
	onNext: (unit: UnitId) => void;
	retrying: boolean;
	onRetrySave: () => void;
}) {
	const [nudgeDismissed, setNudgeDismissed] = useState(false);
	const { correct, xp, perfect } = score;
	const firstGo = reps.filter((r) => !r.item.again);
	const rightFirst = firstGo.filter((r) => firstTry(r) === "right").length;
	const accuracy = firstGo.length ? Math.round((rightFirst / firstGo.length) * 100) : 0;
	const mastery = useMemo(() => computeLessonMastery(reps), [reps]);
	const flowNudge = useMemo(
		() =>
			computeFlowNudge({
				mode,
				focus,
				unit,
				stage,
				firstTryRight: mastery.firstTryRight,
				total: mastery.total,
				missedReps: reps.filter((rep) => !rep.item.again && firstTry(rep) !== "right"),
			}),
		[mode, focus, unit, stage, mastery, reps],
	);
	const sessionMinutes = practiceMs && practiceMs >= 60_000 ? Math.max(1, Math.round(practiceMs / 60_000)) : null;
	// One line per sentence: a miss and its "once more" rep are the same item.
	const missed = firstGo.filter(
		(r, i) => firstTry(r) !== "right" && firstGo.findIndex((o) => o.item.sentence === r.item.sentence) === i,
	);
	// The score is the lesson's own and shows at once. What the server keeps
	// (streak, goal, unit progress) fills its slot when it lands; each slot
	// keeps its size until then, so nothing moves.
	const goalMet = recorded ? recorded.summary.todayXp >= recorded.summary.dailyGoal : false;
	// A Mix-ups lesson moves no unit, so it has no place on the path to show.
	const here = focus ? null : (recorded?.summary.units.find((u) => u.id === unit) ?? null);
	const pairs = new Set(reps.map((r) => r.item.pair?.id).filter(Boolean)).size;
	const wasDone = here ? unitDone(here.lessons - 1, here.accuracy) : false;
	const nextUnit = recorded ? (recorded.summary.units.find((u) => u.id === recorded.summary.next) ?? null) : null;
	const goOn = () => onNext(recorded?.summary.next ?? unit);
	const canGoOn = !!recorded || failed;
	const waiting = !recorded && !failed;

	useEffect(() => {
		const onKey = (e: KeyboardEvent) => {
			if (e.key !== "Enter" || endEnterBlocked(e)) return;
			if (mode === "blitz" || focus) {
				e.preventDefault();
				onAgain();
			} else if (canGoOn) {
				e.preventDefault();
				goOn();
			}
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	});

	const title =
		mode === "blitz"
			? recorded?.newBest
				? "New best."
				: "Time's up."
			: focus === "mixups"
				? perfect
					? "No mix-ups."
					: "Mix-ups done."
				: focus === "personal"
					? perfect
						? "Perfect plan practice."
						: "Plan practice done."
					: here?.done && !wasDone
						? "Unit complete."
						: perfect
							? "Perfect lesson."
							: "Lesson complete.";
	const where =
		mode === "blitz"
			? `${reps.length} answered in 60 seconds`
			: focus === "mixups"
				? `${pairs} ${pairs === 1 ? "pair" : "pairs"} of look-alike words`
				: focus === "personal"
					? "Built from your own mistakes"
					: here
						? whereLine(here, nextUnit)
						: recorded
							? unitInfo(unit).title
							: "";
	const unitComplete = !!here?.done && !wasDone;
	const cheers = mode === "blitz" || (!focus && !unitComplete) ? cheersFor(lessonLanguage()) : null;
	const cheer: CheerKey = mode === "blitz" ? (recorded?.newBest ? "newBest" : "timeUp") : perfect ? "perfect" : "done";
	const stamps = recorded?.newStamps ?? [];
	const split = missed.length > 0;
	const toGoal = recorded ? Math.max(0, recorded.summary.dailyGoal - recorded.summary.todayXp) : 0;
	const queued = recorded?.queued.length ?? 0;
	const enterHint = mode === "blitz" ? "to go again" : focus ? "for another round" : "for the next lesson";
	const nextLabel = nextLessonLabel(mode, focus, unit, nextUnit, warmup);

	return (
		<TaskEnd
			testId="lesson-end"
			wide={split}
			hint={
				failed && !recorded ? <NotSaved onRetry={onRetrySave} busy={retrying} /> : <EnterHint>{enterHint}</EnterHint>
			}
			actions={
				<>
					<Link href="/" className={SECONDARY}>
						Today
					</Link>
					{mode === "blitz" || focus ? (
						<button type="button" onClick={onAgain} className={PRIMARY} data-testid="lesson-next">
							{nextLabel}
						</button>
					) : (
						<button
							type="button"
							disabled={!canGoOn}
							onClick={goOn}
							className={cn(PRIMARY, "max-w-full whitespace-nowrap")}
							data-testid="lesson-next"
						>
							<span className="truncate">{nextLabel}</span>
						</button>
					)}
				</>
			}
		>
			<div className={cn("lanna-end", split && "lanna-end-split")}>
				<header className="min-w-0 [grid-area:head]">
					<p className="q-date flex items-center gap-1.5">
						<QIcon name={mode === "blitz" ? "fast" : "check"} className="text-teal" />
						{mode === "blitz"
							? "Blitz"
							: focus === "mixups"
								? "Mix-ups"
								: focus === "personal"
									? "Your plan"
									: unitInfo(unit).title}
					</p>
					<h1 className="q-hello">
						{cheers ? (
							<>
								<span lang={lessonLanguage()}>{cheers[cheer].text}</span>{" "}
								<span className="ml-1 font-ui text-[15px] font-[550] tracking-normal text-ink-2">
									{cheers[cheer].gloss}
								</span>
							</>
						) : (
							title
						)}
					</h1>
					{(where || waiting) && (
						<div className="mt-2 flex min-h-7 flex-wrap items-center gap-x-3.5 gap-y-1.5">
							<p className="q-line dim" data-testid="lesson-end-where">
								{where || (waiting && <Pulse className="h-4 w-28 align-middle" />)}
							</p>
							{mode === "lesson" && !focus && !here?.done && (here || waiting) && (
								<ol
									className="q-dots ml-0"
									aria-label={
										here
											? `${Math.min(here.lessons, LESSONS_TO_COMPLETE)} of ${LESSONS_TO_COMPLETE} lessons done`
											: undefined
									}
								>
									{Array.from({ length: LESSONS_TO_COMPLETE }, (_, i) => (
										<li
											key={i}
											className={cn(
												"h-1 w-8 rounded-full",
												!here
													? "animate-pulse motion-reduce:animate-none bg-well-2"
													: i < here.lessons
														? "bg-teal"
														: "bg-well-2",
											)}
										/>
									))}
								</ol>
							)}
						</div>
					)}
				</header>

				{/* A stamp earned by this lesson is pressed onto the page (src/core/stamps.ts). */}
				{stamps.length > 0 && <NewStamps stamps={stamps} />}

				<section
					className={cn("mt-10 [grid-area:score]", split && "lg:sticky lg:top-16 lg:self-start")}
					aria-label="Your score"
					data-testid="lesson-end-score"
				>
					<p className="flex items-baseline gap-2.5">
						<span className="font-ui text-[52px] font-semibold leading-none tracking-[-0.045em] tabular-nums text-foreground">
							{mode === "blitz" ? correct : `${accuracy}%`}
						</span>
						<span className="font-ui text-[15px] font-[550] text-ink-2">
							{mode === "blitz" ? "right" : "right the first time"}
						</span>
					</p>
					{mode !== "blitz" && <PracticeTime ms={practiceMs} how={ACTIVE_TIME_HOW} />}
					{reps.length > 0 && <RepStrip reps={reps} />}
					<Stats className="mt-7 max-w-none">
						<Stat
							label="XP"
							value={failed && !recorded ? "Not counted yet" : `+${xp}`}
							ink={failed && !recorded ? "text-ink-3" : "text-teal-2"}
						/>
						{mode === "blitz" && (
							<Stat label="Best" value={String(Math.max(recorded?.summary.bestBlitz ?? 0, correct))} />
						)}
						<Stat
							label="Today's goal"
							value={recorded ? (goalMet ? "Reached" : `${toGoal} XP to go`) : failed ? "Not counted yet" : null}
							ink={failed && !recorded ? "text-ink-3" : goalMet ? "text-teal-2" : "text-foreground"}
							icon={
								goalMet ? (
									<QIcon name="check" className="size-4" />
								) : recorded ? (
									<QPie frac={recorded.summary.todayXp / recorded.summary.dailyGoal} size={18} />
								) : undefined
							}
						/>
						<Stat
							label="Days in a row"
							value={recorded ? String(recorded.summary.streak.days) : failed ? "Not counted yet" : null}
							ink={failed && !recorded ? "text-ink-3" : undefined}
							icon={failed && !recorded ? undefined : <FlagIcon className="size-4 text-teal" strokeWidth={1.6} />}
						/>
						<Stat
							label="Added to Review"
							value={
								recorded
									? queued > 0
										? `${queued} ${queued === 1 ? "word" : "words"}`
										: "None"
									: failed
										? "Not counted yet"
										: null
							}
							ink={failed && !recorded ? "text-ink-3" : undefined}
						/>
					</Stats>
					{mode === "lesson" && mastery.repaired.length > 0 && (
						<article className="q-card mt-6" data-testid="lesson-end-mastery">
							<div className="q-card-head">
								<span>{sessionMinutes ? `What changed in ${sessionMinutes} min` : "What changed in this lesson"}</span>
								<span className="mins q-num font-[550] text-teal-2">
									+{mastery.repaired.length} {mastery.repaired.length === 1 ? "form" : "forms"} repaired
								</span>
							</div>
							<div className="px-[18px] py-4">
								<div className="grid grid-cols-2 gap-3 text-[13.5px]">
									<div>
										<p className="text-ink-3">First try</p>
										<p className="q-num mt-0.5 text-[18px] font-semibold text-foreground">
											{mastery.firstTryRight} / {mastery.total}
										</p>
									</div>
									<div>
										<p className="text-ink-3">End of lesson</p>
										<p className="q-num mt-0.5 text-[18px] font-semibold text-teal-2">
											{mastery.endRight} / {mastery.total}
										</p>
									</div>
								</div>
								<ul className="mt-4 divide-y divide-[var(--q-line)]">
									{mastery.repaired.slice(0, 3).map((repairedItem) => (
										<li key={repairedItem.id} className="flex items-start gap-2.5 py-2.5 first:pt-0 last:pb-0">
											<button
												type="button"
												onClick={() => void speak(repairedItem.sentence).catch(() => {})}
												aria-label={`Play ${repairedItem.sentence}`}
												className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-md bg-well text-ink-2 hover:text-foreground"
											>
												<Volume2Icon className="size-4" strokeWidth={1.7} />
											</button>
											<div className="min-w-0 flex-1">
												<p className="text-[14.5px] leading-snug text-ink-2" lang={lessonLanguage()}>
													{repairedItem.before}
													<b className="font-semibold text-foreground underline decoration-teal decoration-2 underline-offset-4">
														{repairedItem.answer}
													</b>
													{repairedItem.after}
												</p>
												<p className="mt-0.5 text-[12.5px] text-ink-3" data-no-word-lookup="true">
													{repairedItem.translation}
												</p>
											</div>
											<span className="q-pill shrink-0">Repaired</span>
										</li>
									))}
								</ul>
							</div>
						</article>
					)}
					{flowNudge && !nudgeDismissed && (
						<div className="q-well mt-4" data-testid="lesson-end-flow-nudge">
							<h4 className="text-[14px] font-semibold text-foreground">
								{flowNudge.kind === "steep"
									? `Steep session · ${flowNudge.accuracyPct}% first try`
									: `Smooth session · ${flowNudge.accuracyPct}% first try`}
							</h4>
							<p className="mt-1.5 text-[14px] leading-snug text-ink-2">
								{flowNudge.kind === "steep"
									? flowNudge.triggers.length > 0
										? `Misses clustered on ${flowNudge.triggers.length === 1 ? "trigger" : `${flowNudge.triggers.length} triggers`} (${flowNudge.triggers.join(", ")}). A focused 2-minute warm-up locks the cues in before another full round.`
										: "A focused 2-minute warm-up on this unit's core patterns will make the next round click faster."
									: "You handled nearly every rep on the first try. Step up the challenge so retrieval stays productive."}
							</p>
							<div className="mt-3 flex flex-wrap items-center gap-2">
								{flowNudge.kind === "steep" ? (
									<>
										<Link
											href={`/lesson?unit=${flowNudge.unit}&mode=warmup`}
											className={SECONDARY}
											data-testid="flow-nudge-warmup"
										>
											Start 2-min warm-up
										</Link>
										<button
											type="button"
											onClick={() => setNudgeDismissed(true)}
											className={QUIET}
											data-testid="flow-nudge-dismiss"
										>
											Keep normal lesson
										</button>
									</>
								) : (
									<>
										{flowNudge.canStepUp && (
											<Link
												href={`/lesson?unit=${flowNudge.unit}&stage=strong`}
												className={SECONDARY}
												data-testid="flow-nudge-step-up"
											>
												Step up to strong
											</Link>
										)}
										<Link href="/lesson?mode=blitz" className={QUIET} data-testid="flow-nudge-blitz">
											Try 60s Blitz
										</Link>
										<button
											type="button"
											onClick={() => setNudgeDismissed(true)}
											className={QUIET}
											data-testid="flow-nudge-dismiss"
										>
											Keep normal pace
										</button>
									</>
								)}
							</div>
						</div>
					)}
				</section>

				{split && (
					<section
						className="mt-12 [grid-area:list] lg:mt-10"
						aria-labelledby="lesson-worked"
						data-testid="lesson-end-worked"
						data-word-lookup-enabled="true"
					>
						<h2 id="lesson-worked" className="q-sh mb-0">
							<QIcon name="rule" />
							Not right the first time
							<small>{missed.length}</small>
						</h2>
						<p className="mt-1 font-prose text-[14px] text-ink-3">
							One square per try: the first, then the one when it came back.
						</p>
						<WorkedGroups missed={missed} reps={reps} />
					</section>
				)}
			</div>
			<SourcesNote feature="lesson" className="mt-14" />
		</TaskEnd>
	);
}

function NewStamps({ stamps }: { stamps: StampState[] }) {
	const one = stamps.length === 1 ? stamps[0] : null;
	return (
		<div
			className="mt-8 flex flex-wrap items-center gap-x-3.5 gap-y-3 [grid-area:stamp] sm:mt-0 sm:max-w-[22rem] sm:flex-nowrap sm:self-end"
			data-testid="lesson-new-stamps"
		>
			<span className="flex shrink-0" aria-hidden="true">
				{stamps.map((st, i) => (
					<span key={st.id} className={cn("flex", i > 0 && "-ml-3", i % 2 ? "rotate-3" : "-rotate-6")}>
						<StampDisc state={st} size={one ? "md" : "sm"} pressed />
					</span>
				))}
			</span>
			<div className="min-w-40 flex-1 sm:min-w-0">
				<p className="font-ui text-xs font-semibold text-teal-2">{one ? "New stamp" : `${stamps.length} new stamps`}</p>
				{one ? (
					<>
						<p className="font-ui text-[15px] font-semibold text-foreground" lang={lessonLanguage()}>
							{one.name}
						</p>
						<p className="font-ui text-[13px] text-ink-3">{one.line}</p>
					</>
				) : (
					<p className="font-ui text-sm font-semibold leading-snug text-foreground">
						{stamps.map((st, i) => (
							<span key={st.id}>
								{i > 0 && " · "}
								<span lang={lessonLanguage()} title={st.line}>
									{st.name}
								</span>
								<span className="sr-only">: {st.line}</span>
							</span>
						))}
					</p>
				)}
			</div>
		</div>
	);
}

function RepStrip({ reps }: { reps: Rep[] }) {
	const firstGo = reps.filter((r) => !r.item.again);
	const cameBack = reps.filter((r) => r.item.again);
	const backRight = cameBack.filter((r) => firstTry(r) === "right").length;
	const keys = (["right", "almost", "missed"] as const)
		.map((kind) => ({ kind, n: firstGo.filter((r) => firstTry(r) === kind).length }))
		.filter((k) => k.n > 0);
	const step = Math.min(14, 280 / reps.length);
	const tiles = (group: Rep[], offset: number) => (
		<ol
			className={cn("flex h-7 min-w-0", reps.length > 24 ? "gap-px" : "gap-[3px]")}
			style={{ flex: `${group.length} 1 0` }}
		>
			{group.map((r, i) => (
				<li key={i} className="flex-1">
					<Mark
						kind={firstTry(r)}
						className="lanna-tile h-full rounded-[3px]"
						style={{ animationDelay: `${Math.round((offset + i) * step)}ms` }}
					/>
				</li>
			))}
		</ol>
	);
	return (
		<figure className="mt-5" data-testid="lesson-end-strip">
			<div className="flex gap-2.5" aria-hidden="true">
				{tiles(firstGo, 0)}
				{cameBack.length > 0 && tiles(cameBack, firstGo.length)}
			</div>
			<figcaption className="mt-2.5 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 font-ui text-[12.5px] text-ink-3">
				<span className="flex flex-wrap items-center gap-x-3.5 gap-y-1">
					{keys.map((k) => (
						<span key={k.kind} className="flex items-center gap-1.5">
							<Mark kind={k.kind} className="size-2.5 shrink-0 rounded-[2px]" />
							<CapLabel>
								{k.n} {k.kind}
							</CapLabel>
						</span>
					))}
				</span>
				{cameBack.length > 0 && (
					<span>
						Came back: {backRight} of {cameBack.length} right
					</span>
				)}
			</figcaption>
		</figure>
	);
}

/** The line under the end-screen heading (the unit is named above it):
 *  lesson N of 3, or the unit is done and here is what follows. */
function whereLine(
	here: { title: string; lessons: number; done: boolean; accuracy: number | null },
	next: { id: UnitId; title: string } | null,
): string {
	if (!here.done)
		return `Lesson ${Math.min(here.lessons, LESSONS_TO_COMPLETE)} of ${LESSONS_TO_COMPLETE}${next && next.title !== here.title ? ` · Up next: ${next.title}` : ""}`;
	if (here.lessons === LESSONS_TO_COMPLETE || !next || next.title === here.title)
		return `${here.title} is done · ${here.lessons} lessons`;
	return `${here.title} is done. Up next: ${next.title}`;
}

type WorkedFate = "again" | "once" | "fixed";

const WORKED_GROUPS: Array<{ fate: WorkedFate; label: string }> = [
	{ fate: "again", label: "Missed again when it came back" },
	{ fate: "once", label: "Missed, not asked again" },
	{ fate: "fixed", label: "Right when it came back" },
];

function WorkedGroups({ missed, reps }: { missed: Rep[]; reps: Rep[] }) {
	const rows = missed.map((rep) => {
		const back = reps.find((o) => o.item.again && o.item.sentence === rep.item.sentence);
		const fate: WorkedFate = !back ? "once" : firstTry(back) === "missed" ? "again" : "fixed";
		return { rep, back, fate };
	});
	return (
		<div className="mt-5 flex flex-col gap-7">
			{WORKED_GROUPS.map(({ fate, label }) => {
				const group = rows.filter((r) => r.fate === fate);
				if (group.length === 0) return null;
				return (
					<div key={fate} data-testid={`lesson-worked-${fate}`}>
						<p
							className={cn(
								"flex items-center gap-2 font-ui text-[13px] font-[550]",
								fate === "again" ? "text-miss" : fate === "fixed" ? "text-teal-2" : "text-ink-2",
							)}
						>
							{label}
							<span className="font-[450] text-ink-3 tabular-nums">{group.length}</span>
						</p>
						<ul className="mt-1.5 divide-y divide-[var(--q-line)] border-t border-[var(--q-line)]">
							{group.map((r) => (
								<WorkedRow key={r.rep.item.id} rep={r.rep} back={r.back} />
							))}
						</ul>
					</div>
				);
			})}
		</div>
	);
}

function WorkedRow({ rep, back }: { rep: Rep; back: Rep | undefined }) {
	const { item, verdict, given } = rep;
	const target = lessonLanguage();
	const answerLang = item.kind === "meaning" || item.task?.kind === "grid" ? undefined : target;
	const firstAnswer = rep.first?.verdict === "wrong" ? rep.first.given : "";
	const quoted = (text: string, ink: string) => (
		<span className={cn("font-medium", ink)} lang={answerLang}>
			“{text}”
		</span>
	);
	const attempt =
		verdict === "wrong" ? (
			given ? (
				<>
					{item.kind === "meaning" || item.kind === "choose"
						? "You picked"
						: item.kind === "build"
							? "You built"
							: "You wrote"}{" "}
					{quoted(given, "text-miss")}
				</>
			) : null
		) : verdict === "accents" ? (
			<>Accents off: {quoted(given, "text-ink-2")}</>
		) : rep.first?.peeked ? (
			"Right with help"
		) : firstAnswer ? (
			<>Right on the second try, after {quoted(firstAnswer, "text-miss")}</>
		) : (
			"Right with help"
		);
	const history = `First try ${firstTry(rep)}${back ? `, ${firstTry(back)} when it came back` : ""}`;
	return (
		<li className="grid grid-cols-[1.75rem_minmax(0,1fr)_auto] items-start gap-x-3 py-3">
			<span className="mt-1 flex gap-[3px]" role="img" aria-label={history} title={history}>
				<Mark kind={firstTry(rep)} className="h-4 w-2.5 rounded-[2px]" />
				{back && <Mark kind={firstTry(back)} className="h-4 w-2.5 rounded-[2px]" />}
			</span>
			<div className="min-w-0">
				<p
					className="font-prose text-[17px] font-medium leading-snug tracking-[-0.008em] text-foreground"
					lang={target}
				>
					{item.before}
					<b className="rounded-[4px] bg-[var(--q-teal-wash)] px-0.5 font-semibold text-teal-2 [box-decoration-break:clone]">
						{item.pair ? (item.form ?? item.answer) : item.answer}
					</b>
					{item.after}
				</p>
				<p data-no-word-lookup="true" className="mt-0.5 font-prose text-[14.5px] leading-snug text-ink-3">
					{item.translation}
				</p>
				{attempt && (
					<p data-no-word-lookup="true" className="mt-1 font-ui text-[12.5px] text-ink-3">
						{attempt}
					</p>
				)}
			</div>
			<button
				type="button"
				onClick={() => void speak(item.sentence)}
				className="lanna-press -mr-1.5 flex size-8 items-center justify-center rounded-full text-ink-3 hover:bg-well hover:text-ink-2 pointer-coarse:size-11"
				aria-label={`Play: ${item.sentence}`}
				title="Play"
			>
				<Volume2Icon className="size-4" strokeWidth={1.6} />
			</button>
		</li>
	);
}
