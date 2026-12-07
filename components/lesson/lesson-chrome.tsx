"use client";
import { cn } from "@/lib/utils";
import { KBD, PRIMARY, QUIET } from "@/components/ui/learn-buttons";
import { Dock } from "@/components/task-frame";
import { type ItemKind } from "@/src/core";
import { type Rep, repTone, REP_FORM, LESSON_COLUMN } from "./lesson-shared";

/** The lesson's progress as one dash per question (the mockup's dots): teal
 *  once answered right, red for a miss, the one in front of you pale teal,
 *  the rest ahead grey. The bar is also the lesson's record. */
export function LessonTrail({
	reps,
	index,
	total,
	answered,
}: {
	reps: Rep[];
	index: number;
	total: number;
	answered: boolean;
}) {
	const n = Math.max(total, 1);
	return (
		<div
			role="progressbar"
			aria-valuemin={0}
			aria-valuemax={100}
			aria-valuenow={Math.round((index / n) * 100)}
			aria-label={`${index} of ${total} done`}
			className="flex flex-1 items-center"
			data-testid="lesson-trail"
		>
			<ol className="flex w-full items-center gap-1">
				{Array.from({ length: n }, (_, i) => {
					const rep = i < index ? reps[i] : i === index && answered ? reps[i] : undefined;
					const current = i === index && !answered;
					const tone = !rep ? (current ? "bg-teal-line" : "bg-well-2") : repTone(rep);
					return <li key={i} className={cn("h-1 flex-1 rounded-full transition-colors duration-150", tone)} />;
				})}
			</ol>
		</div>
	);
}

/** The keys that answer this kind of rep, shown beside the actions. Hidden
 *  on phone widths, where there is no keyboard to press. */
function ActionHint({ kind, options }: { kind: ItemKind; options: number }) {
	const key = (k: string) => <kbd className={KBD}>{k}</kbd>;
	return (
		<p className="hidden items-center gap-1.5 font-ui text-[13px] text-ink-3 pointer-fine:flex">
			{kind === "type" || kind === "listen" ? (
				<>{key("Enter")} to check</>
			) : kind === "build" ? (
				<>Tap the words in order · {key("Backspace")} takes one back</>
			) : options > 1 ? (
				<>
					{key("1")}–{key(String(options))} to pick
				</>
			) : null}
		</p>
	);
}

export function ActionBar({
	kind,
	options,
	ready,
	blitz,
	onDontKnow,
}: {
	kind: ItemKind;
	options: number;
	ready: boolean;
	blitz: boolean;
	onDontKnow: () => void;
}) {
	return (
		<Dock>
			<div className={cn(LESSON_COLUMN, "flex min-h-20 items-center justify-between gap-4 py-4")}>
				<ActionHint kind={kind} options={options} />
				<div className="ml-auto flex items-center gap-2">
					{/* Always there, even before anything is typed: a learner who does
					    not know the answer can leave the rep without typing a guess. */}
					{!blitz && (
						<button type="button" onClick={onDontKnow} className={QUIET} data-testid="lesson-dont-know">
							I don&apos;t know
						</button>
					)}
					{kind !== "choose" && kind !== "meaning" && !blitz && (
						<button type="submit" form={REP_FORM} disabled={!ready} className={PRIMARY} data-testid="lesson-check">
							Check
						</button>
					)}
				</div>
			</div>
		</Dock>
	);
}

/** The leave question: staying is the default (focused, and what Escape
 *  does), leaving is the deliberate second choice. */
export function LeaveDialog({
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
				aria-labelledby="lesson-leave-title"
				aria-describedby="lesson-leave-body"
				onClick={(e) => e.stopPropagation()}
				className="lanna-menu-in q-card w-full max-w-sm p-6 text-center shadow-raise-hi"
				data-testid="lesson-leave-confirm"
			>
				<h2 id="lesson-leave-title" className="font-ui text-xl font-semibold tracking-[-0.018em] text-foreground">
					Leave this lesson?
				</h2>
				<p id="lesson-leave-body" className="mt-2 font-prose text-[15px] leading-relaxed text-ink-3">
					You have answered {answered} of {total}. If you leave now,{" "}
					{answered === 1 ? "that answer is" : "those answers are"} dropped and the lesson does not count.
				</p>
				<div className="mt-6 flex flex-col gap-2">
					<button type="button" autoFocus onClick={onStay} className={PRIMARY} data-testid="lesson-leave-stay">
						Keep going
					</button>
					<button type="button" onClick={onLeave} className={QUIET} data-testid="lesson-leave-confirm-leave">
						Leave
					</button>
				</div>
			</div>
		</div>
	);
}

export function statusLine(current: Rep | null, miss: string | null): string {
	if (current) {
		const { item, verdict } = current;
		const expected =
			item.kind === "meaning"
				? item.translation
				: item.kind === "build"
					? item.sentence
					: item.pair
						? (item.form ?? item.answer)
						: item.answer;
		if (verdict === "exact") return current.assisted ? "Right, with help." : "Right.";
		return `${verdict === "accents" ? "Almost: check the accents." : "Not quite."} Correct answer: ${expected}`;
	}
	return miss !== null ? `Not “${miss}”. One more try.` : "";
}
