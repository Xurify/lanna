import Link from "next/link";
import { bareUnitTitle, countsTowardChapter, type ChapterState } from "@/src/core";
import { ChapterTrail } from "@/components/chapter-trail";
import { QIcon } from "@/components/quiet/icon";

export function ChapterProgress({ chapter, showTrail = false }: { chapter: ChapterState; showTrail?: boolean }) {
	const goal = chapter.units.find((unit) => unit.kind === "goal");
	const title = goal && bareUnitTitle(goal.title).replace(/^Can /, "I can ");
	const units = chapter.units.filter(countsTowardChapter);
	const meter = (
		<div className="flex flex-1 gap-1" aria-hidden="true">
			{units.map((unit) => (
				<span
					key={unit.id}
					className="h-2 flex-1 overflow-hidden rounded-sm bg-[var(--q-line-2)]"
					title={bareUnitTitle(unit.title)}
				>
					<span
						className="block h-full origin-left bg-teal motion-safe:transition-transform"
						style={{ transform: `scaleX(${unit.status === "skipped" ? 1 : unit.progress})` }}
					/>
				</span>
			))}
		</div>
	);
	const label = chapter.done ? "Chapter complete" : "Chapter goal";
	if (showTrail) {
		return (
			<Link
				href="/curriculum"
				className="chapter-link mt-3 flex items-center justify-between gap-3 rounded-xl bg-well px-4 py-4 @lg:px-5"
				data-testid="chapter-progress"
			>
				<div className="min-w-0 flex-1">
					<div className="text-[13px] font-medium text-ink-2">
						{label} · {chapter.title}
					</div>
					<div className="mt-1 text-lg font-semibold leading-tight tracking-tight @lg:text-xl">
						{title ?? chapter.tagline}
					</div>
					<div className="mt-3 flex max-w-72 flex-wrap items-center gap-x-3 gap-y-2 text-[13px] text-ink-2">
						<span className="q-num whitespace-nowrap">
							{chapter.doneCount} of {chapter.total} units
						</span>
						<div className="min-w-24 flex-1">{meter}</div>
					</div>
				</div>
				<div className="w-[38%] max-w-60 shrink-0">
					<ChapterTrail done={chapter.doneCount} total={chapter.total} />
				</div>
				<QIcon name="chev" className="shrink-0 text-ink-2 @max-lg:hidden" />
			</Link>
		);
	}
	return (
		<Link
			href="/curriculum"
			className="group mt-5 block rounded-xl bg-well px-4 py-3.5 hover:bg-well-2"
			data-testid="chapter-progress"
		>
			<div className="flex items-center justify-between gap-3 text-[13px] text-ink-2">
				<span className="font-[550]">
					{label} · {chapter.title}
				</span>
				<span className="q-num shrink-0">
					{chapter.doneCount} of {chapter.total} units
				</span>
			</div>
			<div className="mt-1 flex items-center justify-between gap-3">
				<span className="text-[18px] font-semibold leading-tight tracking-[-0.015em]">{title ?? chapter.tagline}</span>
				<QIcon name="chev" className="shrink-0 text-ink-3 group-hover:text-teal" />
			</div>
			<div className="mt-3">{meter}</div>
		</Link>
	);
}
