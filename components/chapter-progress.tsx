import Link from "next/link";
import { bareUnitTitle, countsTowardChapter, type ChapterState } from "@/src/core";
import { QIcon } from "@/components/quiet/icon";

export function ChapterProgress({ chapter }: { chapter: ChapterState }) {
	const goal = chapter.units.find((unit) => unit.kind === "goal");
	const title = goal && bareUnitTitle(goal.title).replace(/^Can /, "I can ");
	const units = chapter.units.filter(countsTowardChapter);
	return (
		<Link
			href="/curriculum"
			className="group mt-5 block rounded-xl bg-well px-4 py-3.5 hover:bg-well-2"
			data-testid="chapter-progress"
		>
			<div className="flex items-center justify-between gap-3 text-[13px] text-ink-2">
				<span className="font-[550]">
					{chapter.done ? "Chapter complete" : "Chapter goal"} · {chapter.title}
				</span>
				<span className="q-num shrink-0">
					{chapter.doneCount} of {chapter.total} units
				</span>
			</div>
			<div className="mt-1 flex items-center justify-between gap-3">
				<span className="text-[18px] font-semibold leading-tight tracking-[-0.015em]">{title ?? chapter.tagline}</span>
				<QIcon name="chev" className="shrink-0 text-ink-3 group-hover:text-teal" />
			</div>
			<div className="mt-3 flex gap-1" aria-hidden="true">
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
		</Link>
	);
}
