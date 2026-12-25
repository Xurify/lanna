import Link from "next/link";
import { cn } from "@/lib/utils";
import { bareUnitTitle, type ArcStepState, type ChapterState } from "@/src/core";
import { ChapterTrail } from "@/components/chapter-trail";
import { QIcon } from "@/components/quiet/icon";
import { StepName } from "@/components/step-name";

function StepStrip({ steps }: { steps: readonly ArcStepState[] }) {
	return (
		<ol className="flex gap-1" aria-label="Steps of this chapter" data-testid="chapter-steps">
			{steps.map((step) => (
				<li key={step.id} className="min-w-0 flex-1" data-status={step.status}>
					<span className="block h-2 overflow-hidden rounded-sm bg-[var(--q-line-2)]">
						<span
							className="block h-full origin-left bg-teal motion-safe:transition-transform"
							style={{ transform: `scaleX(${step.total ? step.done / step.total : 0})` }}
						/>
					</span>
					<span
						className={cn(
							"mt-1.5 block text-xs @max-lg:sr-only",
							step.status === "now" ? "font-semibold text-teal-2" : "text-ink-3",
						)}
					>
						<StepName step={step} short />
						<span className="sr-only">
							, {step.done} of {step.total} done
						</span>
					</span>
				</li>
			))}
		</ol>
	);
}

function NextStep({ steps }: { steps: readonly ArcStepState[] }) {
	const next = steps.find((step) => step.status === "now");
	const done = steps.filter((step) => step.status === "done").length;
	return (
		<p className="text-pretty text-sm text-ink-2" data-testid="chapter-next-step">
			<span className="whitespace-nowrap">
				{done} of {steps.length} steps done
			</span>
			{next && (
				<>
					{" · "}
					<span className="whitespace-nowrap">
						Next: <StepName step={next} />
					</span>
				</>
			)}
		</p>
	);
}

export function ChapterProgress({
	chapter,
	steps,
	day,
	showTrail = false,
}: {
	chapter: ChapterState;
	steps: readonly ArcStepState[];
	day?: number;
	showTrail?: boolean;
}) {
	const goal = chapter.units.find((unit) => unit.kind === "goal");
	const title = goal ? bareUnitTitle(goal.title).replace(/^Can /, "I can ") : chapter.tagline;
	const label = `${day ? `Day ${day} of “${chapter.title}”` : chapter.title}`;
	const done = steps.filter((step) => step.status === "done").length;
	return (
		<Link
			href="/curriculum"
			className={cn(
				"chapter-link group @container block rounded-xl bg-well px-4 py-4 hover:bg-well-2 @lg:px-5",
				showTrail ? "mt-3" : "mt-5",
			)}
			data-testid="chapter-progress"
		>
			<div className="flex items-center justify-between gap-3">
				<div className="min-w-0 flex-1">
					<div className="text-sm font-medium text-ink-2">{label}</div>
					<div className="mt-1 text-pretty text-lg font-semibold leading-tight tracking-tight @lg:text-xl">{title}</div>
					<div className="mt-2">
						<NextStep steps={steps} />
					</div>
				</div>
				{showTrail && (
					<div className="w-1/3 max-w-52 shrink-0">
						<ChapterTrail done={done} total={steps.length} />
					</div>
				)}
				<QIcon name="chev" className="shrink-0 text-ink-2 @max-lg:hidden" />
			</div>
			<div className="mt-3">
				<StepStrip steps={steps} />
			</div>
		</Link>
	);
}
