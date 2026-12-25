import { useEffect, useState } from "react";
import Link from "next/link";
import { ClapperboardIcon, GlobeIcon, SquareIcon } from "lucide-react";
import { TASK_NAME, formatElapsed, runningTasks, useBackgroundTasks } from "@/components/background-tasks";
import { stopTask } from "@/components/task-actions";
import { useTaskRun } from "@/components/task-follow-up";
import { CapLabel } from "@/components/ui/cap-label";
import type { BackgroundTask } from "@/src/core";

const TASK_ICON = { video: ClapperboardIcon, language: GlobeIcon } as const;

function useNow(): number {
	const [now, setNow] = useState(Date.now);
	useEffect(() => {
		const timer = setInterval(() => setNow(Date.now()), 1000);
		return () => clearInterval(timer);
	}, []);
	return now;
}

export function BackgroundSection() {
	const { tasks } = useBackgroundTasks();
	const { busy, run } = useTaskRun();
	const now = useNow();
	const running = runningTasks(tasks);
	return (
		<section data-testid="background-section" className="border-t border-border px-3 pt-2.5 pb-3">
			<div className="flex h-6 items-center justify-between px-2.5 text-xs text-ink-3">
				<h2 className="font-semibold text-balance">In the background</h2>
				<Link href="/tasks" className="q-hit font-medium text-primary hover:underline">
					All tasks
				</Link>
			</div>
			{running.length > 0 && (
				<ul className="mt-1 flex max-h-[40dvh] flex-col gap-1 overflow-y-auto">
					{running.map((task) => (
						<RunningTask
							key={task.id}
							task={task}
							elapsed={formatElapsed(now - task.startedAt)}
							stopping={busy === task.id}
							onStop={() => void run(task.id, () => stopTask(task.id))}
						/>
					))}
				</ul>
			)}
		</section>
	);
}

interface RunningTaskProps {
	task: BackgroundTask;
	elapsed: string;
	stopping: boolean;
	onStop: () => void;
}

function RunningTask({ task, elapsed, stopping, onStop }: RunningTaskProps) {
	const [asking, setAsking] = useState(false);
	const Icon = TASK_ICON[task.kind];
	return (
		<li className="flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs text-ink-3 transition-colors hover:bg-accent">
			<Link href="/tasks" className="flex min-w-0 flex-1 items-center gap-2">
				<Icon className="size-3.5 shrink-0" />
				<span className="min-w-0 flex-1">
					<span className="block truncate font-medium text-foreground">{task.title}</span>
					<span className="block truncate">{task.step || TASK_NAME[task.kind]}</span>
				</span>
				{!asking && <span className="shrink-0 tabular-nums">{elapsed}</span>}
			</Link>
			{asking ? (
				<>
					<button
						type="button"
						disabled={stopping}
						onClick={onStop}
						className="q-hit h-7 shrink-0 rounded-md bg-miss-soft px-2 font-medium text-miss disabled:opacity-50"
					>
						<CapLabel>Stop</CapLabel>
					</button>
					<button
						type="button"
						onClick={() => setAsking(false)}
						className="q-hit h-7 shrink-0 rounded-md px-2 font-medium hover:bg-well hover:text-foreground"
					>
						<CapLabel>Keep</CapLabel>
					</button>
				</>
			) : (
				<button
					type="button"
					onClick={() => setAsking(true)}
					aria-label={`Stop ${task.title}`}
					className="q-hit grid size-7 shrink-0 place-items-center rounded-md hover:bg-miss-soft hover:text-miss"
				>
					<SquareIcon className="size-3" />
				</button>
			)}
		</li>
	);
}
