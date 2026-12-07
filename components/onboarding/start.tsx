"use client";

/**
 * Setup (onboarding, 2026-10-28) — the minute that replaces
 * the placement chat. Four short screens, every one skippable, no model
 * call anywhere:
 *
 *   1  What it is for        — can-do purposes that map onto the map's
 *                              goals and scenes; the target follows
 *   2  What you bring        — the languages you know and how well,
 *                              how much of the language already
 *   3  Time                  — minutes a day, days a week, and the date
 *                              that pace reaches the target
 *   4  Where you stand       — the placement drill (src/core/onboarding.ts
 *                              staircase), or "start at the beginning"
 *
 * The profile is written to progress.json after screen 3 (PUT
 * /api/progress {goal}), so skipping the drill loses nothing; the drill's
 * result (POST /api/placement) tests units out and picks the first
 * chapter. Everything the tutor later needs is in that record.
 * ?edit=1 reopens the same screens pre-filled, with a re-check option.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeftIcon, CheckIcon, FlagIcon, LoaderCircleIcon, XIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { PRIMARY, SECONDARY } from "@/components/ui/learn-buttons";
import { useActiveTime } from "@/components/use-active-time";
import { UnitIcon } from "@/components/lesson/unit-icon";
import { startTutorChat } from "@/components/lesson/tutor";
import { EdgeStage, LadderStage, WordsStage, type CheckStart } from "@/components/onboarding/placement-check";
import { Chips, explainChoices, LanguagePicker, NumberPicker, PickSome } from "@/components/onboarding/controls";
import { HoursSheet } from "@/components/hours-sheet";
import { SourcesNote } from "@/components/sources/sources-note";
import {
	CEFR_ORDER,
	allChapters,
	DEFAULT_DAYS_PER_WEEK,
	etaFromScratch,
	explanationLanguages,
	GUIDED_HOURS,
	knownLanguages,
	MAX_EXPLAIN,
	MAX_PURPOSE_NOTE,
	MAX_PURPOSES,
	MINUTE_CHOICES,
	MAX_MINUTES,
	priorsFor,
	PURPOSES,
	suggestedLevel,
	LEVEL_CAN_DO,
	levelFitLine,
	parallelsLine,
	unitInfo,
	type Cefr,
	type Lang,
	type LangLevel,
	type LearnerGoal,
	type LessonItem,
	type PlacementOutcome,
	type Prior,
	type ProbeVerdict,
	type Purpose,
	type UnitId,
	type VocabEstimate,
} from "@/src/core";
import { useActiveLanguage } from "@/components/speech";

type Step = 1 | 2 | 3 | 4;

interface Draft {
	purposes: Purpose[];
	purposeNote: string;
	examLevel: Cefr | null;
	levelOverride: Cefr | null;
	languages: Lang[];
	languageLevels: Partial<Record<Lang, LangLevel>>;
	explainIn: Lang[];
	prior: Prior;
	minutes: number;
	days: number;
}

const COLUMN = "mx-auto w-full max-w-2xl px-6";

/** When a language leaves the known list it leaves the explanation list too; English stands in for an empty one. */
export function keepExplain(explain: readonly Lang[], languages: readonly Lang[]): Lang[] {
	const kept = explain.filter((l) => l === "en" || languages.includes(l));
	return kept.length ? kept : ["en"];
}

function monthOf(iso: string | null): string {
	if (!iso) return "—";
	return new Date(`${iso}T12:00:00`).toLocaleDateString("en-GB", { month: "long", year: "numeric" });
}

function draftFrom(goal: LearnerGoal | null): Draft {
	return {
		purposes: goal?.purposes ?? [],
		purposeNote: goal?.purposeNote ?? "",
		examLevel: null,
		levelOverride: goal?.onboardedAt && goal.level ? goal.level : null,
		languages: goal?.onboardedAt ? knownLanguages(goal) : (goal?.languages ?? []),
		languageLevels: goal?.languageLevels ?? {},
		explainIn: goal?.onboardedAt ? explanationLanguages(goal) : [],
		prior: goal?.prior ?? "none",
		minutes: goal?.minutesPerDay ?? 20,
		days: goal?.daysPerWeek ?? DEFAULT_DAYS_PER_WEEK,
	};
}

export function Start({
	target,
	goal,
	edit,
	hoursDone,
	onCheck = false,
}: {
	/** The language being learned (the running profile). */ target: { code: string; english: string };
	goal: LearnerGoal | null;
	edit: boolean;
	hoursDone: number;
	currentChapter: string;
	/** Open on the check (the last screen), not the first. */ onCheck?: boolean;
}) {
	const router = useRouter();
	const [step, setStep] = useState<Step>(onCheck ? 4 : 1);
	const [d, setD] = useState<Draft>(() => draftFrom(goal));
	const [saving, setSaving] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const [check, setCheck] = useState<CheckStart | null>(null);
	const [stage, setStage] = useState<"ladder" | "edge" | "words">("ladder");
	const [checkMs, setCheckMs] = useState(0);
	// Only the level check is practice, not the setup form around it: the
	// clock starts when the check loads and ends when it is saved.
	const activeTime = useActiveTime("placement", "interactive", { start: false });
	const [outcome, setOutcome] = useState<CheckResult | null>(null);
	const [drilling, setDrilling] = useState(false);
	const [hoursOpen, setHoursOpen] = useState(false);
	const savingRef = useRef(false);

	const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((x) => ({ ...x, [k]: v }));
	const examLevel = d.examLevel ?? undefined;
	const suggested = suggestedLevel(d.purposes, examLevel);
	const blocked =
		step === 1 ? d.purposes.includes("exam") && !d.examLevel : step === 2 ? d.languages.length === 0 : false;
	const level = d.levelOverride ?? suggested;
	const eta = etaFromScratch(level, d.minutes, d.days, hoursDone, new Date());
	const tz = new Date().getTimezoneOffset();

	useEffect(() => {
		if (step === 4 || hoursOpen || saving) return;
		const onKey = (event: KeyboardEvent) => {
			if (hoursOpen || saving || document.querySelector("[data-lanna-menu]")) return;
			const targetElement = event.target as HTMLElement | null;
			if (
				event.key !== "Enter" ||
				(targetElement && targetElement.closest("input,select,textarea,button,[role=radio],[role=checkbox]"))
			) {
				return;
			}
			event.preventDefault();
			void next();
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	});

	const save = useCallback(
		async (extra: Record<string, unknown> = {}) => {
			savingRef.current = true;
			setSaving(true);
			setError(null);
			try {
				const response = await fetch(`/api/progress?tz=${tz}`, {
					method: "PUT",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify({
						goal: {
							level,
							minutesPerDay: d.minutes,
							daysPerWeek: d.days,
							purposes: d.purposes,
							purposeNote: d.purposes.includes("other") ? d.purposeNote : "",
							languages: d.languages,
							languageLevels: d.languageLevels,
							explainIn: d.explainIn,
							prior: d.prior,
							onboarded: true,
							...extra,
						},
					}),
				});
				if (!response.ok) throw new Error(String(response.status));
				return true;
			} catch {
				setError("Couldn't save. Try again.");
				return false;
			} finally {
				savingRef.current = false;
				setSaving(false);
			}
		},
		[d, level, tz],
	);

	const next = async () => {
		if (blocked || saving || savingRef.current) return;
		if (step < 3) return setStep((step + 1) as Step);
		if (step === 3) {
			if (await save()) setStep(4);
		}
	};
	const skipAll = async () => {
		// Skipping still records that setup was seen, with sane defaults.
		if (
			await fetch(`/api/progress?tz=${tz}`, {
				method: "PUT",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ goal: { onboarded: true } }),
			})
				.then((r) => r.ok)
				.catch(() => false)
		)
			router.push("/");
		else setError("Couldn't skip setup. Try again.");
	};

	const loadDrill = async (recheck: boolean) => {
		setDrilling(true);
		setError(null);
		try {
			const res = await fetch(`/api/placement${recheck ? "?recheck=1" : ""}`);
			if (!res.ok) throw new Error(String(res.status));
			setStage("ladder");
			setCheck((await res.json()) as CheckStart);
			activeTime.restart();
		} catch {
			setError("Couldn't build the check. Try again.");
		} finally {
			setDrilling(false);
		}
	};

	/** The ladder is done: the tutor's questions at the edge come next. */
	const ladderDone = useCallback((ms: number) => {
		setCheckMs(ms);
		setStage("edge");
	}, []);

	const edgeDone = useCallback(() => setStage("words"), []);

	const finishCheck = async () => {
		if (!check) return;
		setSaving(true);
		try {
			const res = await fetch("/api/placement", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ id: check.id, ms: checkMs, activeMs: activeTime.finish(), tz }),
			});
			if (!res.ok) throw new Error(String(res.status));
			setOutcome((await res.json()) as CheckResult);
			setCheck(null);
		} catch {
			setError("Couldn't save the check. Try again.");
		} finally {
			setSaving(false);
		}
	};

	const stageError = useCallback((msg: string) => setError(msg), []);

	/** The Socratic follow-up: an Ask chat seeded with the misses. */
	const goDeeper = () => {
		const missed = outcome?.missed ?? [];
		const lines = missed
			.slice(0, 6)
			.map(
				(r) =>
					`- "${r.item.sentence}" (${r.item.translation}): I wrote "${r.given || "nothing"}", the form is "${r.item.answer}" — ${unitInfo(r.item.unit).title}.`,
			);
		const prompt = [
			"Placement follow-up. In the app's placement check I missed these:",
			...lines,
			...(outcome?.probe.summary ? [`The placement tutor's reading of my edge: ${outcome.probe.summary}`] : []),
			"Probe each point with one or two Socratic questions that make me produce the form and say what decided it, so you can tell a slip from a gap. Then teach the one that matters most for what I need " +
				target.english +
				" for.",
		].join("\n");
		void startTutorChat(router, { title: "Placement follow-up", prompt }).catch(() =>
			setError("Couldn't open the tutor. Check Settings → AI models."),
		);
	};

	const withoutTarget = (langs: readonly Lang[]) => langs.filter((l) => l !== target.code);

	const progress = step === 4 && outcome ? 4 : step;

	return (
		<div className="fixed inset-0 z-40 flex flex-col overflow-y-auto bg-background" data-testid="start">
			<div className="lanna-drag absolute inset-x-0 top-0 h-13" aria-hidden="true" />
			<header className={cn(COLUMN, "relative flex h-16 items-center gap-4 pt-2")}>
				{step > 1 && !check && !outcome ? (
					<button
						type="button"
						onClick={() => setStep((step - 1) as Step)}
						aria-label="Back"
						className="lanna-no-drag rounded-lg p-1.5 text-muted-foreground hover:bg-accent hover:text-foreground"
					>
						<ArrowLeftIcon className="size-5" />
					</button>
				) : goal?.onboardedAt ? (
					<Link
						href="/"
						aria-label="Close"
						className="lanna-no-drag rounded-lg p-1.5 text-muted-foreground hover:bg-accent hover:text-foreground"
					>
						<XIcon className="size-5" />
					</Link>
				) : (
					// First run: Today sends a fresh profile here, so closing
					// is the same as skipping (the record is stamped either way).
					<button
						type="button"
						onClick={() => void skipAll()}
						aria-label="Skip setup"
						className="lanna-no-drag rounded-lg p-1.5 text-muted-foreground hover:bg-accent hover:text-foreground"
					>
						<XIcon className="size-5" />
					</button>
				)}
				<ol className="flex flex-1 items-center gap-1.5" aria-label={`Step ${step} of 4`}>
					{[1, 2, 3, 4].map((i) => (
						<li
							key={i}
							className={cn("h-2 flex-1 rounded-full transition-colors", i <= progress ? "bg-go" : "bg-accent")}
						/>
					))}
				</ol>
				<span className="font-ui text-xs font-semibold tabular-nums text-muted-foreground">{step} of 4</span>
				{!edit && !outcome && (
					<button
						type="button"
						onClick={() => void skipAll()}
						className="lanna-no-drag font-ui text-xs font-semibold text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
						data-testid="start-skip"
					>
						Skip for now
					</button>
				)}
			</header>

			<main className={cn(COLUMN, "flex-1 py-6")}>
				{step === 1 && (
					<section className="lanna-rise" data-testid="start-purposes">
						<Heading
							title={`What is ${target.english} for?`}
							line={`Pick up to ${MAX_PURPOSES}. This sets your target and which scenes you practice, so the tutor does not have to ask.`}
						/>
						<div className="mt-6 grid gap-3 sm:grid-cols-2">
							{PURPOSES.map((p) => {
								const on = d.purposes.includes(p.id);
								const full = !on && d.purposes.length >= MAX_PURPOSES;
								return (
									<button
										key={p.id}
										type="button"
										aria-pressed={on}
										disabled={full}
										onClick={() => set("purposes", on ? d.purposes.filter((x) => x !== p.id) : [...d.purposes, p.id])}
										className={cn(
											"lanna-press flex items-start gap-3 rounded-2xl border-2 bg-card px-4 py-3.5 text-left transition-colors",
											on ? "border-go bg-go/10" : "border-border hover:border-foreground/40",
											full && "opacity-50",
										)}
										data-testid={`purpose-${p.id}`}
									>
										<span
											className={cn(
												"flex size-10 shrink-0 items-center justify-center rounded-xl",
												on ? "bg-go text-go-ink" : "bg-accent text-foreground",
											)}
										>
											<UnitIcon name={p.glyph} className="size-5" />
										</span>
										<span className="min-w-0">
											<span className="flex items-center gap-2 font-ui text-base font-semibold text-foreground">
												{p.title}
												{p.id !== "other" && (
													<span className="rounded-md bg-accent px-1.5 py-0.5 font-ui text-[11px] font-semibold text-muted-foreground">
														{p.level}
													</span>
												)}
											</span>
											<span className="block font-prose text-sm text-muted-foreground">{p.blurb}</span>
										</span>
									</button>
								);
							})}
						</div>
						{d.purposes.includes("other") && (
							<Field label="What for?" hint="in your words; the tutor reads this">
								<textarea
									value={d.purposeNote}
									onChange={(e) => set("purposeNote", e.target.value.slice(0, MAX_PURPOSE_NOTE))}
									rows={2}
									maxLength={MAX_PURPOSE_NOTE}
									placeholder="e.g. Moving to Košice next spring for a nursing job; I want to follow the ward and the paperwork."
									aria-label={`What ${target.english} is for, in your words`}
									className="q-field w-full resize-none rounded-xl px-4 py-3 font-prose text-base"
									data-testid="purpose-note"
								/>
							</Field>
						)}
						{d.purposes.includes("exam") && (
							<Field label="The exam's level">
								<Chips
									items={CEFR_ORDER.map((l) => ({ id: l, title: l }))}
									value={d.examLevel}
									onPick={(v) => set("examLevel", v)}
									label="The exam's level"
									testid="exam-level"
								/>
							</Field>
						)}
					</section>
				)}

				{step === 2 && (
					<section className="lanna-rise" data-testid="start-you">
						<Heading
							title="What you bring"
							line={`The tutor explains in a language you choose, and knows which of your languages a ${target.english} rule resembles.`}
						/>
						<Field
							label="Languages you know"
							hint="any language you can read a simple text in; then your level, on the CEFR"
						>
							<LanguagePicker
								exclude={target.code}
								value={d.languages}
								levels={d.languageLevels}
								onChange={(languages, languageLevels) =>
									setD((x) => ({
										...x,
										languages,
										languageLevels,
										explainIn: keepExplain(withoutTarget(x.explainIn), languages),
									}))
								}
							/>
							<p className="mt-3 font-prose text-sm text-muted-foreground" data-testid="parallels-line">
								{parallelsLine({ languages: d.languages, languageLevels: d.languageLevels }, target)}
							</p>
						</Field>
						<Field
							label="Explain to me in"
							hint={`up to ${MAX_EXPLAIN}: the tutor explains in the first and adds the key line in the second`}
						>
							<PickSome
								items={explainChoices(withoutTarget(d.languages))}
								value={withoutTarget(d.explainIn)}
								onChange={(v) => set("explainIn", v)}
								max={MAX_EXPLAIN}
								fallback="en"
								label="Explain to me in"
								testid="explain-in"
							/>
							<p className="mt-3 font-prose text-sm text-muted-foreground">Lesson rules stay in English for now.</p>
						</Field>
						<Field label={`${target.english} so far`}>
							<Choices items={priorsFor(target.english)} value={d.prior} onPick={(v) => set("prior", v)} />
						</Field>
					</section>
				)}

				{step === 3 && (
					<section className="lanna-rise" data-testid="start-time">
						<Heading
							title="How much time?"
							line="A short session every day beats a long one on Sunday. The plan is cut to fit this."
						/>
						<Field label="Minutes a day" hint="any number up to ten hours">
							<NumberPicker
								value={d.minutes}
								onChange={(v) => set("minutes", v)}
								quick={MINUTE_CHOICES}
								min={5}
								max={MAX_MINUTES}
								step={5}
								unit="min"
								label="Minutes a day"
								testid="minutes"
							/>
						</Field>
						<Field label="Days a week">
							<Chips
								items={[1, 2, 3, 4, 5, 6, 7].map((n) => ({ id: n, title: String(n) }))}
								value={d.days}
								onPick={(v) => set("days", v)}
								label="Days a week"
								testid="days"
							/>
						</Field>
						<div className="mt-8 rounded-2xl border bg-card px-5 py-4" data-testid="start-target">
							<div className="flex flex-wrap items-center gap-x-3 gap-y-2">
								<FlagIcon className="size-4 text-flame" />
								<p className="font-ui text-base font-semibold text-foreground">
									Target {level}
									<span className="font-normal text-muted-foreground">
										{" "}
										· about {GUIDED_HOURS[level]} guided hours · at this pace around{" "}
									</span>
									{monthOf(eta)}
								</p>
							</div>
							<p className="mt-2 font-prose text-sm text-foreground" data-testid="start-level-cando">
								{LEVEL_CAN_DO[level]}
							</p>
							<p className="mt-1.5 font-prose text-sm text-muted-foreground" data-testid="start-level-fit">
								{levelFitLine(level, d.purposes, examLevel) ||
									(d.purposes.includes("other")
										? "The map has no level for your own goal: pick the one that sounds like you."
										: "Nothing picked, so A2: enough to get by.")}{" "}
								The date moves as you finish units.
							</p>
							<div className="mt-3 flex flex-wrap items-center gap-3">
								<span className="font-ui text-sm text-foreground">Aim for</span>
								<Chips
									items={CEFR_ORDER.map((l) => ({
										id: l,
										title: l,
										hint: `${LEVEL_CAN_DO[l]} About ${GUIDED_HOURS[l]} guided hours${l === suggested ? " · suggested" : ""}`,
									}))}
									value={level}
									onPick={(v) => set("levelOverride", v === suggested ? null : v)}
									label="Target level"
									testid="start-level"
								/>
								{level !== suggested && (
									<button
										type="button"
										onClick={() => set("levelOverride", null)}
										className="font-ui text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground"
									>
										Back to {suggested}, the suggested one
									</button>
								)}
								<button
									type="button"
									onClick={() => setHoursOpen(true)}
									className="font-ui text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground"
									data-testid="start-hours"
								>
									How long does it take?
								</button>
							</div>
						</div>
					</section>
				)}

				{step === 4 && !check && !outcome && (
					<section className="lanna-rise" data-testid="start-check">
						<Heading
							title={
								edit && goal?.placedAt
									? "Re-check where you stand?"
									: d.prior === "none"
										? "You start at the beginning"
										: "Where do you stand?"
							}
							line={
								edit && goal?.placedAt
									? `Your last check (${goal.placedAt.slice(0, 10)}) found ${goal.placedLevel}. A re-check starts at your current chapter, never below it, and replaces that result.`
									: d.prior === "none"
										? "First words and the present tense are the first lesson. If you know more than you said, a short check can skip you ahead."
										: "An adaptive check: every sentence is chosen from your answers so far, so it finds your edge in about a dozen typed answers. Then the tutor asks a few questions at that edge, and a two-minute word check counts your vocabulary. Units you hold are ticked off the map; the ones you miss come first in your plan."
							}
						/>
						<div className="mt-8 flex flex-col gap-3 sm:flex-row">
							{d.prior === "none" && !(edit && goal?.placedAt) ? (
								<>
									<Link href="/" className={PRIMARY} data-testid="start-begin">
										Start learning
									</Link>
									<button type="button" onClick={() => void loadDrill(false)} disabled={drilling} className={SECONDARY}>
										{drilling ? <LoaderCircleIcon className="size-5 animate-spin" /> : null}
										Take the check anyway
									</button>
								</>
							) : (
								<>
									<button
										type="button"
										onClick={() => void loadDrill(!!(edit && goal?.placedAt))}
										disabled={drilling}
										className={PRIMARY}
										data-testid="start-drill"
									>
										{drilling ? <LoaderCircleIcon className="size-5 animate-spin" /> : null}
										{edit && goal?.placedAt ? "Re-check my level" : "Start the check"}
									</button>
									<Link href="/" className={SECONDARY}>
										{edit ? "Keep it as it is" : "Skip, start at the beginning"}
									</Link>
								</>
							)}
						</div>
						<p className="mt-4 font-prose text-sm text-muted-foreground">
							About a dozen typed sentences, then the tutor's questions, then the words: five minutes or so, no hints. A
							typed answer the dictionary did not expect is judged by the tutor, not marked wrong. Every answer is kept
							in your lesson log.
						</p>
					</section>
				)}

				{step === 4 && check && (
					<section>
						{stage === "ladder" && (
							<LadderStage key={check.id} start={check} onDone={ladderDone} onError={stageError} />
						)}
						{stage === "edge" && <EdgeStage id={check.id} onDone={edgeDone} onError={stageError} />}
						{stage === "words" && !saving && (
							<WordsStage id={check.id} onDone={() => void finishCheck()} onError={stageError} />
						)}
						{stage === "words" && saving && (
							<p className="mt-8 flex items-center gap-2 font-prose text-lg text-muted-foreground" role="status">
								<LoaderCircleIcon className="size-5 animate-spin" /> Working out where you stand…
							</p>
						)}
					</section>
				)}

				{step === 4 && outcome && <Result outcome={outcome} edit={edit} onDeeper={goDeeper} target={target.english} />}
			</main>

			<HoursSheet
				open={hoursOpen}
				onClose={() => setHoursOpen(false)}
				minutesPerDay={d.minutes}
				daysPerWeek={d.days}
				target={level}
				hoursDone={hoursDone}
				languages={d.languages}
			/>

			{step < 4 ? (
				<div className="sticky bottom-0 z-10 border-t border-border bg-background">
					{error && (
						<div className={cn(COLUMN, "pt-4")}>
							<p
								className="rounded-xl border border-miss/40 bg-miss-soft px-4 py-3 font-prose text-sm text-foreground"
								role="alert"
							>
								{error}
							</p>
						</div>
					)}
					<div className={cn(COLUMN, "flex min-h-24 items-center justify-between gap-4 py-5")}>
						<p className="font-prose text-sm text-muted-foreground">
							{blocked
								? step === 1
									? "Pick the exam's level to continue"
									: "Pick at least one language to continue"
								: step === 1
									? d.purposes.length
										? `${d.purposes.length} picked · Enter continues`
										: "Pick at least one, or just continue"
									: "Enter continues"}
						</p>
						<button
							type="button"
							onClick={() => void next()}
							disabled={saving || blocked}
							className={PRIMARY}
							data-testid="start-next"
						>
							{saving ? <LoaderCircleIcon className="size-5 animate-spin" /> : null}
							{step === 3 ? "Save and continue" : "Continue"}
						</button>
					</div>
				</div>
			) : (
				error && (
					<div className={cn(COLUMN, "pb-6")}>
						<p
							className="rounded-xl border border-miss/40 bg-miss-soft px-4 py-3 font-prose text-sm text-foreground"
							role="alert"
						>
							{error}
						</p>
					</div>
				)
			)}
		</div>
	);
}

function Heading({ title, line }: { title: string; line: string }) {
	return (
		<div>
			<h1 className="font-ui text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">{title}</h1>
			<p className="mt-2 font-prose text-lg text-muted-foreground">{line}</p>
		</div>
	);
}

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
	return (
		<div className="mt-7">
			<p className="mb-3 font-ui text-xs font-semibold tracking-wide first-letter:uppercase text-muted-foreground">
				{label}
				{hint && <span className="font-normal"> · {hint}</span>}
			</p>
			{children}
		</div>
	);
}

function Choices<T extends string>({
	items,
	value,
	onPick,
}: {
	items: ReadonlyArray<{ id: T; title: string; line: string }>;
	value: T;
	onPick: (v: T) => void;
}) {
	return (
		<div className="grid gap-2 sm:grid-cols-2" role="radiogroup">
			{items.map((it) => {
				const on = it.id === value;
				return (
					<button
						key={it.id}
						type="button"
						role="radio"
						aria-checked={on}
						onClick={() => onPick(it.id)}
						className={cn(
							"lanna-press flex items-center gap-3 rounded-2xl border-2 bg-card px-4 py-3 text-left transition-colors",
							on ? "border-go bg-go/10" : "border-border hover:border-foreground/40",
						)}
						data-testid={`choice-${it.id}`}
					>
						<span
							className={cn(
								"flex size-6 shrink-0 items-center justify-center rounded-full border-2",
								on ? "border-go bg-go text-go-ink" : "border-border",
							)}
						>
							{on && <CheckIcon className="size-4" strokeWidth={3} />}
						</span>
						<span className="min-w-0">
							<span className="block font-ui text-base font-semibold text-foreground">{it.title}</span>
							<span className="block font-prose text-sm text-muted-foreground">{it.line}</span>
						</span>
					</button>
				);
			})}
		</div>
	);
}

/** The check's result: the level with its evidence — the tiers, the
 *  tutor's reading of the edge, the words counted, what was tested out,
 *  what comes first in the plan — and the two ways on: the path, or the
 *  tutor for more. */
interface CheckResult extends PlacementOutcome {
	probe: { verdicts: ProbeVerdict[]; summary: string; skipped: boolean };
	vocabulary: VocabEstimate | null;
	missed: Array<{ item: LessonItem; given: string }>;
}

const RESULT_INK: Record<ProbeVerdict["result"], string> = {
	held: "bg-go-soft text-go",
	slip: "bg-warn-soft text-warn",
	gap: "bg-miss-soft text-miss",
};

function Result({
	outcome,
	edit,
	onDeeper,
	target,
}: {
	outcome: CheckResult;
	edit: boolean;
	onDeeper: () => void;
	/** The language's English name. */ target: string;
}) {
	const lang = useActiveLanguage();
	const chapter = allChapters().find((c) => c.id === outcome.startChapter);
	const skipped = useMemo(
		() =>
			allChapters().slice(
				0,
				Math.max(
					0,
					allChapters().findIndex((c) => c.id === outcome.startChapter),
				),
			).length,
		[outcome.startChapter],
	);
	const title = (id: UnitId) => unitInfo(id).title;
	const missed = outcome.missed;
	return (
		<section className="lanna-rise" data-testid="start-result">
			<div className="lanna-pop mx-auto flex size-20 items-center justify-center rounded-full bg-gold/15 text-gold">
				<FlagIcon className="size-10" />
			</div>
			<h1 className="mt-5 text-center font-ui text-4xl font-semibold text-foreground">
				{skipped === 0
					? "Starting at the beginning"
					: outcome.ceiling
						? "Beyond the check"
						: `You start at ${outcome.level}`}
			</h1>
			<p className="mt-2 text-center font-prose text-lg text-muted-foreground">
				{outcome.ceiling
					? `The check stops at B1 grammar and you held all of it, so you start in “${chapter?.title ?? outcome.startChapter}” (${outcome.level}); the lessons measure you from here`
					: chapter
						? `You start in “${chapter.title}”`
						: "You start at the top"}
				{skipped > 0 && ` · ${skipped} chapter${skipped === 1 ? "" : "s"} behind you, open to revisit`}
			</p>

			<ol className="mt-6 flex flex-col gap-1 rounded-2xl border bg-card p-3" aria-label="Tiers">
				{outcome.tiers.map((t) => (
					<li key={t.id} className="flex items-center gap-3 px-2 py-1.5">
						<span
							className={cn(
								"flex size-7 shrink-0 items-center justify-center rounded-full font-ui text-xs font-semibold",
								t.passed ? "bg-go text-go-ink" : "bg-accent text-muted-foreground",
							)}
						>
							{t.passed ? <CheckIcon className="size-4" strokeWidth={3} /> : t.level}
						</span>
						<span className="min-w-0 flex-1 font-ui text-sm font-semibold text-foreground">
							{t.level} · {t.title}
						</span>
						<span className="font-ui text-xs tabular-nums text-muted-foreground">
							{t.held
								? "held from before · not asked again"
								: t.reps === 0
									? t.passed
										? "held · below where you entered"
										: "not reached"
									: `${t.correct}/${t.reps} ${t.passed ? "· passed" : "· your edge"}`}
						</span>
					</li>
				))}
			</ol>

			{(outcome.probe.summary || outcome.probe.verdicts.length > 0) && (
				<div className="mt-4 rounded-2xl border bg-card p-4 text-left" data-testid="result-edge">
					<p className="font-ui text-xs font-semibold tracking-wide text-muted-foreground">
						The tutor's reading of your edge
					</p>
					{outcome.probe.summary && (
						<p className="mt-1 font-prose text-base text-foreground">{outcome.probe.summary}</p>
					)}
					{outcome.probe.verdicts.length > 0 && (
						<ul className="mt-2 flex flex-wrap gap-1.5" aria-label="Verdicts">
							{outcome.probe.verdicts.map((v, i) => (
								<li
									key={i}
									className={cn("rounded-md px-2 py-0.5 font-ui text-xs font-semibold", RESULT_INK[v.result])}
									title={v.note}
								>
									{title(v.unit)}: {v.result}
								</li>
							))}
						</ul>
					)}
				</div>
			)}

			<div className="mt-4 grid gap-3 sm:grid-cols-2">
				{outcome.vocabulary && (
					<div className="rounded-2xl border bg-card p-4" data-testid="result-words">
						<p className="font-ui text-xs font-semibold tracking-wide text-muted-foreground">Words</p>
						<p className="mt-1 font-prose text-base text-foreground">
							About <b>{outcome.vocabulary.size.toLocaleString("en-GB")}</b> words recognized (a rough size from 40
							words, off by a fifth or more)
							{outcome.vocabulary.reliable
								? ""
								: ` — you ticked words that are not ${target} words, so treat this as generous`}
							.
						</p>
						<ul className="mt-2 flex flex-wrap gap-1.5" aria-label="By frequency band">
							{outcome.vocabulary.bands.map((b) => (
								<li key={b.id} className="rounded-md bg-accent px-2 py-0.5 font-ui text-xs text-foreground">
									{b.from === 0 ? "top" : b.from.toLocaleString("en-GB")}–{b.to.toLocaleString("en-GB")}:{" "}
									{Math.round(b.share * 100)}%
								</li>
							))}
						</ul>
					</div>
				)}
				{outcome.testedOut.length > 0 && (
					<div className="rounded-2xl border bg-card p-4">
						<p className="font-ui text-xs font-semibold tracking-wide text-go">Tested out</p>
						<p className="mt-1 font-prose text-sm text-foreground">{outcome.testedOut.map(title).join(", ")}</p>
					</div>
				)}
				{outcome.weak.length > 0 && (
					<div className="rounded-2xl border bg-card p-4">
						<p className="font-ui text-xs font-semibold tracking-wide text-flame">First in your plan</p>
						<p className="mt-1 font-prose text-sm text-foreground">{outcome.weak.map(title).join(", ")}</p>
					</div>
				)}
			</div>

			{missed.length > 0 && (
				<div className="mt-4 rounded-2xl border bg-card p-4 text-left">
					<p className="font-ui text-xs font-semibold tracking-wide text-muted-foreground">The evidence</p>
					<ul className="mt-2 flex flex-col gap-2">
						{missed.slice(0, 6).map((r, i) => (
							<li key={i} className="font-prose text-base leading-snug">
								<span className="text-foreground" lang={lang?.code}>
									{r.item.before}
									<b>{r.item.answer}</b>
									{r.item.after}
								</span>
								<span className="block text-sm text-muted-foreground">
									You wrote “{r.given || "—"}” · {title(r.item.unit)}
								</span>
							</li>
						))}
					</ul>
				</div>
			)}

			<div className="mt-8 flex flex-col gap-3 sm:flex-row sm:justify-center">
				<Link href="/" className={PRIMARY} data-testid="start-done">
					{edit ? "Back to Today" : "Start learning"}
				</Link>
				{missed.length > 0 && (
					<button type="button" onClick={onDeeper} className={SECONDARY} data-testid="start-deeper">
						Go deeper with the tutor
					</button>
				)}
			</div>
			<p className="mt-4 text-center font-prose text-sm text-muted-foreground">
				{missed.length > 0
					? `The tutor starts from these sentences and teaches the one that matters most for what you need ${target} for.`
					: "Nothing missed, so nothing for the tutor to probe: the lessons measure you from here."}
			</p>
			<SourcesNote feature="placement" className="mt-6 text-left" />
		</section>
	);
}
