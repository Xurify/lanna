"use client";

import Link from "next/link";
import { RotateCcwIcon } from "lucide-react";
import { speak, useActiveLanguage } from "@/components/speech";
import { QIcon } from "@/components/quiet/icon";
import { EnterHint, SentenceRow, SentenceRows, Stat, Stats, TaskEnd, TaskFrame } from "@/components/task-frame";
import { CapLabel } from "@/components/ui/cap-label";
import { PRIMARY, SECONDARY } from "@/components/ui/learn-buttons";
import {
	bareUnitTitle,
	curriculumUnit,
	EXAM_PASS_MARK,
	unitHref,
	unitsToReview,
	type ExamItem,
	type ExamScore,
} from "@/src/core";

export interface ExamOutcome {
	opened: string | null;
	testedOut: number;
	queued: number;
}

export type ExamSaving = { state: "saving" } | { state: "failed" } | { state: "saved"; outcome: ExamOutcome };

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

function outcomeLine(score: ExamScore, saving: ExamSaving): string {
	const need = Math.ceil(EXAM_PASS_MARK * score.total);
	if (!score.passed)
		return `${need} of ${score.total} passes. Look at what slipped, then try again whenever you like: the questions change.`;
	if (saving.state !== "saved") return `${need} of ${score.total} passes.`;
	const { opened, testedOut } = saving.outcome;
	const parts = [
		opened ? `“${opened}” is open.` : "This chapter is behind you.",
		testedOut
			? `${count(testedOut, "unit", "units")} you had not finished ${testedOut === 1 ? "counts" : "count"} as tested out and ${testedOut === 1 ? "stays" : "stay"} open for practice.`
			: "",
	];
	return parts.filter(Boolean).join(" ");
}

function ReviewLinks({ units }: { units: readonly string[] }) {
	const links = units.flatMap((id) => {
		const unit = curriculumUnit(id);
		const href = unit && unitHref(unit);
		return unit && href ? [{ id, href, title: bareUnitTitle(unit.title) }] : [];
	});
	if (!links.length) return null;
	return (
		<section className="mt-8" data-testid="exam-review">
			<h2 className="q-sh text-balance">What to look at first</h2>
			<ul className="divide-y divide-line-2">
				{links.map((link) => (
					<li key={link.id}>
						<Link
							href={link.href}
							className="flex min-h-11 items-center justify-between gap-3 text-base font-medium hover:text-teal-2"
						>
							{link.title}
							<QIcon name="chev" className="shrink-0 text-ink-3" />
						</Link>
					</li>
				))}
			</ul>
		</section>
	);
}

export function ExamResult({
	title,
	items,
	score,
	saving,
	drawing,
	error,
	onRetry,
	onSaveAgain,
}: {
	title: string;
	items: readonly ExamItem[];
	score: ExamScore;
	saving: ExamSaving;
	drawing: boolean;
	error: string | null;
	onRetry: () => void;
	onSaveAgain: () => void;
}) {
	const lang = useActiveLanguage();
	const missed = items.filter((item) => score.misses.includes(item.id));
	const queued = saving.state === "saved" ? saving.outcome.queued : 0;
	const retry = (
		<button
			type="button"
			onClick={onRetry}
			disabled={drawing}
			className={score.passed ? SECONDARY : PRIMARY}
			data-testid="exam-retry"
		>
			<RotateCcwIcon className="size-4" strokeWidth={1.6} />
			<CapLabel>Try again</CapLabel>
		</button>
	);
	const back = (
		<Link href="/curriculum" className={score.passed ? PRIMARY : SECONDARY}>
			Back to your path
		</Link>
	);
	return (
		<TaskFrame>
			<TaskEnd
				testId="exam-result"
				hint={<EnterHint>{score.passed ? "for your path" : "to try again"}</EnterHint>}
				actions={
					<>
						{score.passed ? retry : back}
						{score.passed ? back : retry}
					</>
				}
			>
				<p className="q-date flex items-center gap-1.5">
					<QIcon name="rule" className="text-teal" />
					<CapLabel>Chapter exam · {title}</CapLabel>
				</p>
				<h1 className="q-title mt-1.5 text-balance">{score.passed ? "Passed" : "Not passed yet"}</h1>
				<p className="q-sub max-w-xl text-pretty" data-testid="exam-outcome">
					{outcomeLine(score, saving)}
				</p>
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
				<p className="mt-3 text-pretty font-prose text-sm text-ink-3" data-testid="exam-saved" role="status">
					{saving.state === "saving" && "Saving…"}
					{saving.state === "saved" &&
						(queued
							? `Saved. ${count(queued, "word you missed is", "words you missed are")} now in Review.`
							: "Saved. It shows on your path.")}
					{saving.state === "failed" && (
						<>
							This attempt was not saved, so your path does not show it.{" "}
							<button
								type="button"
								onClick={onSaveAgain}
								className="font-ui font-medium text-ink-2 underline underline-offset-2 hover:text-foreground pointer-coarse:py-3"
								data-testid="exam-save-retry"
							>
								Save again
							</button>
						</>
					)}
				</p>
				{!score.passed && <ReviewLinks units={unitsToReview(items, score.misses)} />}
				{missed.length > 0 && (
					<section className="mt-8" data-testid="exam-misses" data-word-lookup-enabled="true">
						<h2 className="q-sh">Missed</h2>
						<SentenceRows>
							{missed.map((item) => (
								<SentenceRow
									key={item.id}
									sentence={item.sentence}
									lang={lang?.code}
									translation={item.prompt ? `In answer to: ${item.prompt.en}` : item.translation}
									onPlay={() => void speak(item.sentence).catch(() => {})}
									note={
										item.prompt ? undefined : (
											<span>
												The answer is{" "}
												<span className="font-semibold text-teal-2" lang={lang?.code}>
													{item.answer}
												</span>
											</span>
										)
									}
								/>
							))}
						</SentenceRows>
					</section>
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
