"use client";

import { useState } from "react";
import { cn } from "@/lib/utils";
import { QIcon } from "@/components/quiet/icon";
import { CapLabel } from "@/components/ui/cap-label";
import { taskIcon } from "@/components/quiet/task-icons";
import { taskLabel, words } from "@/components/quiet/day-rail";
import { CountryFlag } from "@/components/ui/country-flag";
import type { DayLanguage, PlanTask } from "@/src/core";

export interface PlanStep {
	key: string;
	lang: DayLanguage | null;
	task: PlanTask | null;
	minutes: number;
	done: boolean;
}

interface PlanGroup {
	lang: DayLanguage;
	steps: PlanStep[];
}

function stepTitle(x: PlanStep): string {
	return x.task ? words(x.task).primary : `Set up ${x.lang?.english ?? ""}`;
}

function activityPreview(pending: PlanStep[]) {
	const labels = pending.slice(0, 2).map(({ task }) => (task ? taskLabel(task) : "Setup"));
	if (pending.length > 2) labels.push(`+${pending.length - 2}`);
	return labels.join(" · ");
}

export function choosable(x: PlanStep): boolean {
	return x.task?.id === "watch" && !x.done && (!x.lang || x.lang.running);
}

function TaskRow({
	step,
	busy,
	onStart,
	onChooseVideo,
}: {
	step: PlanStep;
	busy: boolean;
	onStart: (step: PlanStep) => void;
	onChooseVideo?: () => void;
}) {
	const choose = choosable(step) ? onChooseVideo : undefined;
	return (
		<li data-testid={`plan-${step.key}`}>
			<button
				type="button"
				disabled={busy}
				onClick={choose ?? (() => onStart(step))}
				aria-haspopup={choose ? "dialog" : undefined}
				className="day-task flex min-h-12 w-full items-center gap-3 px-4 py-3 text-left text-sm hover:bg-well @lg:px-5"
			>
				<span className="grid w-6 shrink-0 place-items-center text-ink-2">
					<QIcon name={step.done ? "check" : step.task ? taskIcon(step.task) : "flag"} />
				</span>
				<CapLabel className={cn("min-w-0 flex-1 leading-snug", step.done && "text-ink-2 line-through")}>
					{stepTitle(step)}
				</CapLabel>
				{step.task && <CapLabel className="text-[13px] text-ink-3 @max-lg:sr-only">{taskLabel(step.task)}</CapLabel>}
				<CapLabel className="q-num min-w-12 text-right text-[13px] text-ink-2">{step.minutes} min</CapLabel>
				<QIcon name="chev" className="shrink-0 text-ink-3" />
				{step.done && <span className="sr-only">Done</span>}
			</button>
		</li>
	);
}

function TaskList({ id, open, children }: { id: string; open: boolean; children: React.ReactNode }) {
	return (
		<div id={id} className="day-fold" inert={!open}>
			<ol className="divide-y divide-border">{children}</ol>
		</div>
	);
}

export function DayPath({
	groups,
	steps,
	up,
	busy,
	onStart,
	renderNext,
	onChooseVideo,
}: {
	groups: PlanGroup[] | null;
	steps: PlanStep[];
	up: PlanStep | null;
	busy: boolean;
	onStart: (x: PlanStep) => void;
	renderNext: (x: PlanStep) => React.ReactNode;
	onChooseVideo?: () => void;
}) {
	const stops: Array<{ lang: DayLanguage | null; steps: PlanStep[] }> = groups ?? [{ lang: null, steps }];
	const [unfolded, setUnfolded] = useState<Record<string, boolean>>({});
	const [doneShown, setDoneShown] = useState<Record<string, boolean>>({});
	const active = stops.find((stop) => up && stop.steps.includes(up));
	const ordered = active ? [active, ...stops.filter((stop) => stop !== active)] : stops;

	return (
		<div className="day-tasks q-card divide-y divide-border" data-testid="plan-tasks">
			{ordered.map((stop) => {
				if (!stop.steps.length) return null;
				const id = stop.lang?.id ?? "plan";
				const current = stop === active;
				const open = !stop.lang || current || unfolded[id] === true;
				const pending = stop.steps.filter((step) => !step.done);
				const completed = stop.steps.filter((step) => step.done);
				const remaining = pending.reduce((sum, step) => sum + step.minutes, 0);
				const later = pending.filter((step) => step !== up);
				const more = current && later.length > 1;
				const showCompleted = Boolean(doneShown[id]);
				const row = (step: PlanStep) => (
					<TaskRow key={step.key} step={step} busy={busy} onStart={onStart} onChooseVideo={onChooseVideo} />
				);
				const listId = `plan-path-${id}`;
				return (
					<section
						key={id}
						data-testid={stop.lang ? `plan-lang-${stop.lang.id}` : undefined}
						aria-label={stop.lang?.english}
					>
						{!current && stop.lang && (
							<h3>
								<button
									type="button"
									aria-expanded={open}
									aria-controls={listId}
									onClick={() => setUnfolded((u) => ({ ...u, [id]: !u[id] }))}
									className="day-language flex min-h-14 w-full items-center gap-3 px-4 py-3 text-left hover:bg-well @lg:px-5"
								>
									<CountryFlag lang={id} />
									<CapLabel className="text-[15px] font-semibold">{stop.lang.english}</CapLabel>
									{pending.length > 0 && (
										<CapLabel className="text-[13px] leading-snug text-ink-2">{activityPreview(pending)}</CapLabel>
									)}
									<CapLabel className="q-num ml-auto whitespace-nowrap text-[13px] text-ink-2">
										{pending.length ? `${remaining} min` : "Done"}
									</CapLabel>
									<QIcon name="chev" className="day-caret shrink-0 text-ink-2" />
								</button>
							</h3>
						)}
						<TaskList id={listId} open={open}>
							{current && up && (
								<li data-testid={`plan-${up.key}`} data-next="true">
									{renderNext(up)}
								</li>
							)}
							{(more ? later.slice(0, 1) : later).map(row)}
							{more && (
								<li>
									<button
										type="button"
										className="flex min-h-11 w-full items-center justify-center gap-2 text-sm font-medium text-teal-2 hover:bg-well"
										aria-expanded={Boolean(unfolded[id])}
										aria-controls={listId + "-later"}
										onClick={() => setUnfolded((u) => ({ ...u, [id]: !u[id] }))}
									>
										<CapLabel>
											{unfolded[id]
												? "Hide later tasks"
												: `Show ${later.length - 1} more ${later.length === 2 ? "task" : "tasks"}`}
										</CapLabel>
										<QIcon name="chev" className="day-caret" />
									</button>
									<TaskList id={listId + "-later"} open={Boolean(unfolded[id])}>
										{later.slice(1).map(row)}
									</TaskList>
								</li>
							)}
							{current && completed.length > 0 && (
								<li>
									<button
										type="button"
										aria-expanded={showCompleted}
										aria-controls={listId + "-done"}
										onClick={() => setDoneShown((d) => ({ ...d, [id]: !d[id] }))}
										className="flex min-h-11 w-full items-center gap-3 px-4 text-[13px] font-medium text-ink-2 hover:bg-well @lg:px-5"
									>
										<span className="grid w-6 place-items-center text-teal-2">
											<QIcon name="check" />
										</span>
										<CapLabel>{completed.length} completed</CapLabel>
										<QIcon name="chev" className="day-caret ml-auto" />
									</button>
									<TaskList id={listId + "-done"} open={showCompleted}>
										{completed.map(row)}
									</TaskList>
								</li>
							)}
							{!current && completed.map(row)}
						</TaskList>
					</section>
				);
			})}
		</div>
	);
}
