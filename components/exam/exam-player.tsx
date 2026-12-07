"use client";

/**
 * The chapter exam (E14, on the path from E15): eight choose items drawn
 * from the chapter's own units, one at a time. Keys 1–4 pick and Enter
 * moves on. The options and the feedback band are the lesson's own parts:
 * the band sits in the same place for every item, and the blank in the
 * sentence stays a blank, so nothing above the options moves when an answer
 * comes in. The result shows the score, what was missed, and a try again
 * with a fresh draw. The client sends only its picks; the server grades
 * from the seed and keeps the attempt on the record. Record only: nothing
 * is gated yet.
 */

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { readOrigin } from "@/components/origin";
import { RotateCcwIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { sfx } from "@/components/lesson/sound";
import {
	COLUMN,
	Dock,
	endEnterBlocked,
	EnterHint,
	onFocusedControl,
	OptionTile,
	PracticeCard,
	SentenceRow,
	SentenceRows,
	Stat,
	Stats,
	TaskEnd,
	TaskFrame,
	TaskTop,
	VerdictDisc,
} from "@/components/task-frame";
import { KBD, PRIMARY, QUIET, SECONDARY } from "@/components/ui/learn-buttons";
import { QIcon } from "@/components/quiet/icon";
import { belongsToLayoutAccent, EXAM_PASS_MARK, scoreExam, type ExamDraw, type ExamScore } from "@/src/core";
import { speak, stopSpeaking, useActiveLanguage } from "@/components/speech";
import { useActiveTime } from "@/components/use-active-time";

type Phase =
	| { state: "playing" }
	| { state: "saving"; score: ExamScore }
	| { state: "result"; score: ExamScore; recorded: boolean };

export function ExamPlayer({
	chapterId,
	title,
	initial,
}: {
	chapterId: string;
	title: string;
	initial: ExamDraw | null;
}) {
	const router = useRouter();
	const lang = useActiveLanguage();
	const [draw, setDraw] = useState<ExamDraw | null>(initial);
	const [index, setIndex] = useState(0);
	const [picked, setPicked] = useState<number | null>(null);
	const [answers, setAnswers] = useState<number[]>([]);
	const [phase, setPhase] = useState<Phase>({ state: "playing" });
	const [leaving, setLeaving] = useState(false);
	const [drawing, setDrawing] = useState(false);
	const [error, setError] = useState<string | null>(null);
	useActiveTime("lesson", "interactive", { active: phase.state === "playing" });

	const leave = useCallback(() => {
		router.push(readOrigin());
	}, [router]);

	const askLeave = useCallback(() => {
		if (phase.state === "playing" && answers.length > 0) setLeaving(true);
		else leave();
	}, [phase.state, answers.length, leave]);

	useEffect(() => () => stopSpeaking(), []);

	const items = draw?.items ?? [];
	const item = items[Math.min(index, items.length - 1)];
	const empty = draw !== null && items.length === 0;
	const right = picked !== null && item?.options?.[picked] === item?.answer;

	const pick = useCallback(
		(choice: number) => {
			if (phase.state !== "playing" || picked !== null || !item) return;
			setPicked(choice);
			setAnswers((prev) => {
				const next = [...prev];
				next[index] = choice;
				return next;
			});
			if (item.options?.[choice] === item.answer) sfx.right(2);
			else sfx.wrong();
			void speak(item.sentence).catch(() => {});
		},
		[phase, picked, item, index],
	);

	const submitAttempt = useCallback(
		(score: ExamScore) => {
			if (!draw) return;
			setPhase({ state: "saving", score });
			fetch("/api/exam", {
				method: "POST",
				headers: { "content-type": "application/json" },
				body: JSON.stringify({ chapter: chapterId, seed: draw.seed, answers }),
			})
				.then((response) => setPhase({ state: "result", score, recorded: response.ok }))
				.catch(() => setPhase({ state: "result", score, recorded: false }));
		},
		[chapterId, draw, answers],
	);

	const next = useCallback(() => {
		if (phase.state !== "playing" || picked === null || !draw) return;
		if (index + 1 < items.length) {
			setIndex(index + 1);
			setPicked(null);
			return;
		}
		// The exam is over: grade locally for the screen, and send the picks
		// for the server's own grade from the seed — the record.
		submitAttempt(scoreExam(items, answers));
	}, [phase, picked, index, items, answers, draw, submitAttempt]);

	// A fresh draw: for a retry, or for a first draw that did not load.
	const retry = useCallback(() => {
		setDrawing(true);
		setError(null);
		fetch(`/api/exam?chapter=${chapterId}&seed=${Date.now()}`)
			.then((res) => {
				if (!res.ok) throw new Error(`exam draw ${res.status}`);
				return res.json() as Promise<ExamDraw>;
			})
			.then((fresh) => {
				setDraw(fresh);
				setIndex(0);
				setPicked(null);
				setAnswers([]);
				setLeaving(false);
				setPhase({ state: "playing" });
			})
			.catch(() => setError("Could not load a new exam. Check the connection, then try again."))
			.finally(() => setDrawing(false));
	}, [chapterId]);

	useEffect(() => {
		const onKey = (event: KeyboardEvent) => {
			if (belongsToLayoutAccent(event)) return;
			if (event.key === "Escape") {
				event.preventDefault();
				askLeave();
				return;
			}
			if (phase.state !== "playing") {
				if (event.key !== "Enter" || endEnterBlocked(event)) return;
				event.preventDefault();
				if (phase.score.passed) router.push("/curriculum");
				else retry();
				return;
			}
			const choiceNumber = Number(event.key);
			if (choiceNumber >= 1 && choiceNumber <= (item?.options?.length ?? 0)) pick(choiceNumber - 1);
			if ((event.key === "Enter" || event.key === " ") && picked !== null && !onFocusedControl(event)) {
				event.preventDefault();
				next();
			}
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, [pick, next, item, picked, phase, router, retry, askLeave]);

	useEffect(() => {
		if (!leaving) return;
		const onKey = (event: KeyboardEvent) => {
			event.stopImmediatePropagation();
			if (event.key === "Escape") setLeaving(false);
		};
		window.addEventListener("keydown", onKey, true);
		return () => window.removeEventListener("keydown", onKey, true);
	}, [leaving]);

	if (!draw || empty) {
		return (
			<TaskFrame>
				<div className={cn(COLUMN, "my-auto py-10")}>
					<p className="q-date">Chapter exam · {title}</p>
					<h1 className="q-hello">{draw ? "No exam for this chapter yet" : "The exam did not load"}</h1>
					<p className="q-sub max-w-md">
						{draw
							? "This chapter has no words or drills to draw from. The rest of the curriculum still works."
							: "Check the connection, then try again."}
					</p>
					{error && (
						<p className="mt-3 font-ui text-sm text-miss" role="alert">
							{error}
						</p>
					)}
					<div className="q-acts mt-6">
						{!draw && (
							<button type="button" onClick={retry} disabled={drawing} className={PRIMARY}>
								Try again
							</button>
						)}
						<Link href="/curriculum" className={draw ? PRIMARY : SECONDARY}>
							Back to Curriculum
						</Link>
					</div>
				</div>
			</TaskFrame>
		);
	}

	if (phase.state !== "playing") {
		const { score } = phase;
		return (
			<TaskFrame>
				<TaskEnd
					testId="exam-result"
					hint={<EnterHint>{score.passed ? "for Curriculum" : "to try again"}</EnterHint>}
					actions={
						<>
							{score.passed ? (
								<>
									<button
										type="button"
										onClick={retry}
										disabled={drawing}
										className={SECONDARY}
										data-testid="exam-retry"
									>
										<RotateCcwIcon className="size-4" strokeWidth={1.6} />
										Try again
									</button>
									<Link href="/curriculum" className={PRIMARY}>
										Back to Curriculum
									</Link>
								</>
							) : (
								<>
									<Link href="/curriculum" className={SECONDARY}>
										Back to Curriculum
									</Link>
									<button type="button" onClick={retry} disabled={drawing} className={PRIMARY} data-testid="exam-retry">
										<RotateCcwIcon className="size-4" strokeWidth={1.6} />
										Try again
									</button>
								</>
							)}
						</>
					}
				>
					<p className="q-date flex items-center gap-1.5">
						<QIcon name="rule" className="text-teal" />
						Chapter exam · {title}
					</p>
					<h1 className="q-hello">{score.passed ? "Passed." : "Not passed."}</h1>
					<Stats className="mt-7 max-w-none">
						<Stat
							label="Score"
							value={`${score.correct} of ${score.total}`}
							ink={score.passed ? "text-teal-2" : "text-foreground"}
						/>
						<Stat
							label="Pass mark"
							value={`${Math.ceil(EXAM_PASS_MARK * score.total)} of ${score.total}`}
							ink="text-ink-2"
						/>
					</Stats>
					<p className="mt-3 font-prose text-[13px] text-ink-3" data-testid="exam-saved">
						{phase.state === "saving" ? (
							"Saving…"
						) : phase.recorded ? (
							"Saved. It shows in Curriculum."
						) : (
							<>
								This attempt was not saved, so Curriculum will not show it.{" "}
								<button
									type="button"
									onClick={() => submitAttempt(phase.score)}
									className="font-ui font-[550] text-ink-2 underline decoration-[var(--q-line-2)] underline-offset-[3px] hover:text-foreground pointer-coarse:py-3"
									data-testid="exam-save-retry"
								>
									Save again
								</button>
							</>
						)}
					</p>
					{score.misses.length > 0 && (
						<div className="mt-8" data-testid="exam-misses" data-word-lookup-enabled="true">
							<h2 className="q-sh">Missed</h2>
							<SentenceRows>
								{score.misses.map((id) => {
									const missed = items.find((i) => i.id === id);
									if (!missed) return null;
									return (
										<SentenceRow
											key={id}
											sentence={missed.sentence}
											lang={lang?.code}
											translation={missed.translation}
											onPlay={() => void speak(missed.sentence).catch(() => {})}
											note={
												<span>
													The answer is{" "}
													<span className="font-semibold text-teal-2" lang={lang?.code}>
														{missed.answer}
													</span>
												</span>
											}
										/>
									);
								})}
							</SentenceRows>
						</div>
					)}
					{error && (
						<p className="mt-6 font-ui text-sm text-miss" role="alert">
							{error}
						</p>
					)}
				</TaskEnd>
			</TaskFrame>
		);
	}

	// ── playing ──
	return (
		<TaskFrame>
			<TaskTop
				progress={(index + (picked !== null ? 1 : 0)) / items.length}
				label={`Question ${index + 1} of ${items.length}`}
				count={`${index + 1}/${items.length}`}
				onLeave={askLeave}
			/>
			<div className="flex flex-1 flex-col overflow-y-auto pb-8 pt-[9vh]">
				<div className={COLUMN}>
					<PracticeCard icon="grammar" title={`Chapter exam · ${title}`} right={`${index + 1} of ${items.length}`}>
						<p
							className="font-prose text-[28px] font-semibold leading-[1.5] tracking-[-0.032em] text-foreground sm:text-[44px] sm:leading-[64px]"
							lang={lang?.code}
							data-testid="exam-sentence"
							data-word-lookup-enabled={picked !== null ? "true" : "false"}
						>
							{item!.before}
							<span className="q-blank mx-0.5 w-[5ch]" aria-label="blank" />
							{item!.after}
						</p>
						<p className="mt-3 font-prose text-base text-ink-2">{item!.hint}</p>
						<div className="mt-7 grid grid-cols-1 gap-3 sm:grid-cols-2" data-testid="exam-options">
							{item!.options?.map((o, i) => {
								const chosen = picked === i;
								const isAnswer = o === item!.answer;
								return (
									<OptionTile
										key={i}
										n={i + 1}
										lang={lang?.code}
										testId={`exam-option-${i}`}
										disabled={picked !== null}
										onClick={() => pick(i)}
										state={picked === null ? "idle" : isAnswer ? "right" : chosen ? "wrong" : "dim"}
									>
										{o}
									</OptionTile>
								);
							})}
						</div>
					</PracticeCard>
				</div>
			</div>
			{/* One bar at the bottom, in the same place for every item: the keys
			    before an answer, the verdict and Next after it (the lesson's
			    layout). The sentence is shown whole here, so the question above
			    never has to change. */}
			<Dock tone={picked === null ? "plain" : right ? "right" : "miss"} live testId="exam-footer">
				<div className={cn(COLUMN, "flex min-h-20 items-center justify-between gap-4 py-4")}>
					{picked === null ? (
						<p className="hidden items-center gap-1.5 font-ui text-[13px] text-ink-3 pointer-fine:flex">
							<kbd className={KBD}>1</kbd>–<kbd className={KBD}>{item!.options?.length ?? 1}</kbd> to pick
						</p>
					) : (
						<div className="flex min-w-0 items-start gap-3" data-testid="exam-feedback">
							<span className="mt-0.5">
								<VerdictDisc ok={right} />
							</span>
							<div className="min-w-0">
								<p
									className={cn(
										"font-ui text-[19px] font-semibold leading-tight tracking-[-0.015em]",
										right ? "text-teal-2" : "text-miss",
									)}
								>
									{right ? "Right" : "Not quite"}
								</p>
								{!right && (
									<p className="mt-1 font-prose text-[15px] text-foreground">
										The answer is{" "}
										<span className="font-semibold" lang={lang?.code}>
											{item!.answer}
										</span>
										.
									</p>
								)}
								<p className="mt-1 font-prose text-[15px] text-foreground" lang={lang?.code}>
									{item!.sentence}
								</p>
								<p data-no-word-lookup="true" className="font-prose text-sm text-ink-3">
									{item!.translation}
								</p>
							</div>
						</div>
					)}
					{picked !== null && (
						<button type="button" onClick={next} className={cn(PRIMARY, "shrink-0")} data-testid="exam-next">
							{index + 1 < items.length ? "Next" : "Finish"}
						</button>
					)}
				</div>
			</Dock>
			{leaving && (
				<LeaveDialog answered={answers.length} total={items.length} onStay={() => setLeaving(false)} onLeave={leave} />
			)}
		</TaskFrame>
	);
}

function LeaveDialog({
	answered,
	total,
	onStay,
	onLeave,
}: {
	answered: number;
	total: number;
	onStay: () => void;
	onLeave: () => void;
}) {
	return (
		<div
			className="lanna-fade fixed inset-0 z-50 grid place-items-center bg-[rgb(var(--q-shadow-rgb)/0.45)] p-6"
			onClick={onStay}
		>
			<div
				role="alertdialog"
				aria-modal="true"
				aria-labelledby="exam-leave-title"
				aria-describedby="exam-leave-body"
				onClick={(event) => event.stopPropagation()}
				className="lanna-menu-in q-card w-full max-w-sm p-6 text-center shadow-raise-hi"
				data-testid="exam-leave-confirm"
			>
				<h2 id="exam-leave-title" className="font-ui text-xl font-semibold tracking-[-0.018em] text-foreground">
					Leave this exam?
				</h2>
				<p id="exam-leave-body" className="mt-2 font-prose text-[15px] leading-relaxed text-ink-3">
					You have answered {answered} of {total}. If you leave now,{" "}
					{answered === 1 ? "that answer is" : "those answers are"} dropped and the exam does not count.
				</p>
				<div className="mt-6 flex flex-col gap-2">
					<button type="button" autoFocus onClick={onStay} className={PRIMARY} data-testid="exam-leave-stay">
						Keep going
					</button>
					<button type="button" onClick={onLeave} className={QUIET} data-testid="exam-leave-confirm-leave">
						Leave
					</button>
				</div>
			</div>
		</div>
	);
}
