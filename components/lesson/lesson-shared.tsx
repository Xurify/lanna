"use client";

import dynamic from "next/dynamic";
import { cn } from "@/lib/utils";
import { COLUMN } from "@/components/task-frame";
import { unitInfo, type FirstAnswer, type ItemKind, type LessonItem, type RepVerdict } from "@/src/core";

export const GrammarExplain = dynamic(
	() => import("@/components/lesson/grammar-explain").then((module) => module.GrammarExplain),
	{ ssr: false },
);
export const TaskGrid = dynamic(() => import("@/components/lesson/task-grid").then((module) => module.TaskGrid), {
	ssr: false,
});

export type Mode = "lesson" | "blitz";

export interface Rep {
	item: LessonItem;
	given: string;
	verdict: RepVerdict;
	/** Right with help: on the second try after the cue, or with the
	 *  meaning shown early. Earns half (a priced hint). */
	assisted?: boolean;
	/** Right with a recognized valid variant (e.g. zas ↔ zase). */
	variant?: boolean;
	/** The answer before any cue: what the first-try measure counts. */
	first?: FirstAnswer;
	latencyMs?: number;
}

const KIND_LABEL: Record<ItemKind, string> = {
	meaning: "What does it mean?",
	choose: "Choose the right form",
	type: "Type the missing word",
	build: "Build the sentence",
	listen: "Type what you hear",
};

/** A vocabulary rep blanks the word itself, so the ask is the word, not a form. */
export function kindLabel(item: LessonItem): string {
	if (item.task) return item.task.kind === "grid" ? "Read the grid" : "Find the cue";
	if (item.kind === "choose" && unitInfo(item.unit).kind === "words") return "Choose the word";
	if (item.kind === "choose" && unitInfo(item.unit).kind === "pairs") return "Choose the twin";
	if (item.kind === "type" && unitInfo(item.unit).kind === "words") return "Type the word";
	return KIND_LABEL[item.kind];
}

type FirstTry = "right" | "almost" | "missed";

export function firstTry(rep: Rep): FirstTry {
	if (rep.verdict === "wrong" || rep.assisted) return "missed";
	return rep.verdict === "accents" ? "almost" : "right";
}

export function repTone(rep: Rep): string {
	const kind = firstTry(rep);
	return kind === "missed" ? "bg-miss" : kind === "almost" ? "bg-teal/60" : "bg-teal";
}

const MARK: Record<FirstTry, string> = {
	right: "bg-teal",
	almost: "shadow-[inset_0_0_0_2px_var(--q-teal)]",
	missed: "shadow-[inset_0_0_0_2px_var(--q-miss)]",
};

export function Mark({ kind, className, style }: { kind: FirstTry; className?: string; style?: React.CSSProperties }) {
	return (
		<span className={cn("relative block overflow-hidden", MARK[kind], className)} style={style}>
			{kind === "almost" && <span className="absolute inset-x-0 bottom-0 h-1/2 bg-teal" />}
		</span>
	);
}

// ─── One rep ────────────────────────────────────────────────────────────────

/** The rep's form: the footer's Check submits it from outside. */
export const REP_FORM = "lesson-rep";
export const LESSON_COLUMN = cn(COLUMN, "lg:max-w-6xl");

export const WHY_LABEL = "font-ui text-[12.5px] font-semibold text-ink-3 sm:pt-0.5";

/** One labeled fact chip under a right answer: a small caption and the
 *  value, so the footer scans as "Form / How common / Memory". */
export function Fact({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) {
	return (
		<div className="flex items-center gap-2.5 rounded-[10px] bg-card py-1.5 pl-2.5 pr-3.5 shadow-raise">
			<span className="text-ink-3" aria-hidden="true">
				{icon}
			</span>
			<div className="min-w-0">
				<dt className="font-ui text-xs text-ink-3">{label}</dt>
				<dd className="font-prose text-sm font-medium leading-tight text-foreground">{value}</dd>
			</div>
		</div>
	);
}

/** How well the review deck knows this word, in one phrase. */
export function knownLine(known: LessonItem["known"]): string | undefined {
	if (!known) return "not in review yet";
	if (known.state === "new" || known.reps === 0) return "new in review";
	const days = Math.round((Date.parse(known.due) - Date.now()) / 86_400_000);
	const when = days <= 0 ? "due now" : days === 1 ? "back tomorrow" : `back in ${days} days`;
	return known.state === "learning" ? `learning · ${when}` : `known · ${when}`;
}
