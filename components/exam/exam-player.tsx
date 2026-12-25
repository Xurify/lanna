"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { cn } from "@/lib/utils";
import { EXAM_FORM, ExamQuestion } from "@/components/exam/exam-question";
import { ExamResult, type ExamOutcome, type ExamSaving } from "@/components/exam/exam-result";
import { sfx } from "@/components/lesson/sound";
import { readOrigin } from "@/components/origin";
import { speak, stopPageSpeech, useActiveLanguage } from "@/components/speech";
import { COLUMN, Dock, endEnterBlocked, PracticeCard, TaskFrame, TaskTop, VerdictDisc } from "@/components/task-frame";
import { KBD, PRIMARY, QUIET, SECONDARY } from "@/components/ui/learn-buttons";
import { useActiveTime } from "@/components/use-active-time";
import {
	belongsToLayoutAccent,
	compareAnswer,
	EXAM_PASS_MARK,
	examAnswerRight,
	scoreExam,
	type ExamAnswer,
	type ExamDraw,
	type ExamItem,
	type ExamScore,
} from "@/src/core";

type Phase = { state: "playing" } | { state: "result"; score: ExamScore; saving: ExamSaving };

export function ExamPlayer({
	chapterId,
	title,
	initial,
	locked,
	opens,
}: {
	chapterId: string;
	title: string;
	initial: ExamDraw | null;
	locked?: string;
	opens?: string;
}) {
	const router = useRouter();
	const [draw, setDraw] = useState<ExamDraw | null>(initial);
	const [answers, setAnswers] = useState<ExamAnswer[]>([]);
	const [index, setIndex] = useState(0);
	const [phase, setPhase] = useState<Phase>({ state: "playing" });
	const [leaving, setLeaving] = useState(false);
	const [drawing, setDrawing] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const items = draw?.items ?? [];
	const item = items[index];
	const settled = answers.length > index;
	const isRight = settled && !!item && examAnswerRight(item, answers[index]);
	useActiveTime("lesson", "interactive", { active: phase.state === "playing" && !!item });

	const leave = useCallback(() => router.push(readOrigin()), [router]);
	const askLeave = useCallback(() => {
		if (phase.state === "playing" && answers.length > 0) setLeaving(true);
		else leave();
	}, [phase.state, answers.length, leave]);

	useEffect(() => () => stopPageSpeech(), []);

	const settle = useCallback(
		(answer: ExamAnswer) => {
			if (phase.state !== "playing" || settled || !item) return;
			setAnswers((previous) => [...previous, answer]);
			if (examAnswerRight(item, answer)) sfx.right(2);
			else sfx.wrong();
			void speak(item.sentence).catch(() => {});
		},
		[phase.state, settled, item],
	);

	const save = useCallback(
		(score: ExamScore) => {
			if (!draw) return;
			setPhase({ state: "result", score, saving: { state: "saving" } });
			fetch("/api/exam", {
				method: "POST",
				headers: { "content-type": "application/json" },
				body: JSON.stringify({
					chapter: chapterId,
					seed: draw.seed,
					answers,
					tz: new Date().getTimezoneOffset(),
				}),
			})
				.then((response) => {
					if (!response.ok) throw new Error(String(response.status));
					return response.json() as Promise<ExamOutcome>;
				})
				.then((outcome) => setPhase({ state: "result", score, saving: { state: "saved", outcome } }))
				.catch(() => setPhase({ state: "result", score, saving: { state: "failed" } }));
		},
		[chapterId, draw, answers],
	);

	const next = useCallback(() => {
		if (phase.state !== "playing" || !settled) return;
		if (index + 1 < items.length) setIndex(index + 1);
		else save(scoreExam(items, answers));
	}, [phase.state, settled, index, items, answers, save]);

	const retry = useCallback(() => {
		setDrawing(true);
		setError(null);
		fetch(`/api/exam?chapter=${encodeURIComponent(chapterId)}&seed=${Date.now()}`)
			.then((response) => {
				if (!response.ok) throw new Error(String(response.status));
				return response.json() as Promise<ExamDraw>;
			})
			.then((fresh) => {
				setDraw(fresh);
				setIndex(0);
				setAnswers([]);
				setPhase({ state: "playing" });
			})
			.catch(() => setError("Could not load a new exam. Check the connection, then try again."))
			.finally(() => setDrawing(false));
	}, [chapterId]);

	useEffect(() => {
		if (!item) return;
		const onKey = (event: KeyboardEvent) => {
			if (belongsToLayoutAccent(event) || event.repeat || event.metaKey || event.ctrlKey || event.altKey) return;
			if (event.key === "Escape") {
				event.preventDefault();
				if (leaving) setLeaving(false);
				else askLeave();
				return;
			}
			if (leaving) return;
			if (phase.state === "result") {
				if (event.key !== "Enter" || endEnterBlocked(event)) return;
				event.preventDefault();
				if (phase.score.passed) router.push("/curriculum");
				else retry();
				return;
			}
			if (settled) {
				const isOnControl = event.target instanceof Element && !!event.target.closest("a, button");
				if ((event.key !== "Enter" && event.key !== " ") || isOnControl) return;
				event.preventDefault();
				next();
				return;
			}
			const choice = Number(event.key);
			if (item.ask !== "type" && choice >= 1 && choice <= (item.options?.length ?? 0)) settle(choice - 1);
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, [item, settled, phase, leaving, askLeave, next, settle, retry, router]);

	if (locked || !item) {
		return (
			<TaskFrame>
				<div className={cn(COLUMN, "my-auto py-10")} data-testid={locked ? "exam-locked" : "exam-empty"}>
					<p className="q-date">Chapter exam · {title}</p>
					<h1 className="q-hello text-balance">
						{locked ? "This exam is not open yet" : draw ? "No exam for this chapter yet" : "The exam did not load"}
					</h1>
					<p className="q-sub max-w-md text-pretty">
						{locked ? (
							<>
								{locked}. The exam of any open chapter can be taken at any time, so you can skip ahead one chapter after
								another.
							</>
						) : draw ? (
							"There is not enough practice material in this chapter for an exam. It counts as finished when its units are done."
						) : (
							"Check the connection, then try again."
						)}
					</p>
					{error && (
						<p className="mt-3 font-ui text-sm text-miss" role="alert">
							{error}
						</p>
					)}
					<div className="q-acts mt-6">
						{!draw && !locked && (
							<button type="button" onClick={retry} disabled={drawing} className={PRIMARY}>
								Try again
							</button>
						)}
						<Link href="/curriculum" className={draw || locked ? PRIMARY : SECONDARY}>
							Back to your path
						</Link>
					</div>
				</div>
			</TaskFrame>
		);
	}

	if (phase.state === "result") {
		return (
			<ExamResult
				title={title}
				items={items}
				score={phase.score}
				saving={phase.saving}
				drawing={drawing}
				error={error}
				onRetry={retry}
				onSaveAgain={() => save(phase.score)}
			/>
		);
	}

	return (
		<TaskFrame>
			<TaskTop
				progress={(index + (settled ? 1 : 0)) / items.length}
				label={`Question ${index + 1} of ${items.length}`}
				count={`${index + 1}/${items.length}`}
				onLeave={askLeave}
			/>
			<div className="flex flex-1 flex-col overflow-y-auto pb-8 pt-[6vh]">
				<div className={COLUMN}>
					<PracticeCard icon="rule" title={`Chapter exam · ${title}`}>
						{index === 0 && (
							<p className="mb-5 text-pretty font-prose text-base text-ink-3" data-testid="exam-intro">
								{items.length} questions, no hints. {Math.ceil(EXAM_PASS_MARK * items.length)} right{" "}
								{opens ? `opens “${opens}”` : "passes"}, even if some units are not done.
							</p>
						)}
						<ExamQuestion
							key={`${draw!.seed}:${item.id}`}
							item={item}
							answer={answers[index]}
							settled={settled}
							onAnswer={settle}
						/>
					</PracticeCard>
				</div>
			</div>
			<ExamDock
				item={item}
				answer={answers[index]}
				settled={settled}
				isRight={isRight}
				isLast={index + 1 === items.length}
				onSkip={() => settle(null)}
				onNext={next}
			/>
			{leaving && (
				<LeaveDialog answered={answers.length} total={items.length} onStay={() => setLeaving(false)} onLeave={leave} />
			)}
		</TaskFrame>
	);
}

function ExamDock({
	item,
	answer,
	settled,
	isRight,
	isLast,
	onSkip,
	onNext,
}: {
	item: ExamItem;
	answer: ExamAnswer | undefined;
	settled: boolean;
	isRight: boolean;
	isLast: boolean;
	onSkip: () => void;
	onNext: () => void;
}) {
	const lang = useActiveLanguage();
	const isTyped = item.ask === "type";
	const hasAccentSlip =
		isRight &&
		typeof answer === "string" &&
		compareAnswer(item.answer, answer, lang?.tag, item.alternatives) === "accents";
	const why = !isRight && typeof answer === "number" ? item.whys?.[answer] : undefined;
	return (
		<Dock tone={!settled ? "plain" : isRight ? "right" : "miss"} live testId="exam-footer">
			<div className={cn(COLUMN, "flex min-h-20 items-center justify-between gap-4 py-4")}>
				{!settled && !isTyped && (
					<p className="hidden items-center gap-1.5 font-ui text-sm text-ink-3 pointer-fine:flex">
						<kbd className={KBD}>1</kbd>–<kbd className={KBD}>{item.options?.length ?? 1}</kbd> to pick
					</p>
				)}
				{!settled && (
					<button type="button" onClick={onSkip} className={cn(QUIET, !isTyped && "ms-auto")} data-testid="exam-skip">
						I don’t know
					</button>
				)}
				{!settled && isTyped && (
					<button type="submit" form={EXAM_FORM} className={PRIMARY} data-testid="exam-check">
						Check
					</button>
				)}
				{settled && (
					<>
						<div className="flex min-w-0 items-start gap-3" data-testid="exam-feedback">
							<span className="mt-0.5">
								<VerdictDisc ok={isRight} />
							</span>
							<div className="min-w-0 font-prose text-base text-foreground">
								<p className={cn("font-ui text-lg font-semibold leading-tight", isRight ? "text-teal-2" : "text-miss")}>
									{isRight ? "Right" : "Not quite"}
								</p>
								{(!isRight || hasAccentSlip) && (
									<p className="mt-1 text-pretty">
										{hasAccentSlip ? "Watch the accents: " : "The answer is "}
										<span className="font-semibold" lang={lang?.code}>
											{item.answer}
										</span>
									</p>
								)}
								{why && <p className="mt-1 text-pretty text-ink-2">{why}</p>}
								{!item.prompt && (
									<p className="mt-1 text-pretty" lang={lang?.code}>
										{item.sentence}
									</p>
								)}
								<p data-no-word-lookup="true" className="text-pretty text-sm text-ink-3">
									{item.prompt ? `They said: ${item.prompt.en}` : item.translation}
								</p>
							</div>
						</div>
						<button type="button" onClick={onNext} className={cn(PRIMARY, "shrink-0")} data-testid="exam-next">
							{isLast ? "Finish" : "Next"}
						</button>
					</>
				)}
			</div>
		</Dock>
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
