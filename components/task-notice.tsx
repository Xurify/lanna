"use client";

import { usePathname } from "next/navigation";
import { CheckIcon, XIcon } from "lucide-react";
import { useBackgroundTasks } from "@/components/background-tasks";
import { dismissTask } from "@/components/task-actions";
import { TaskFollowUp, useTaskRun } from "@/components/task-follow-up";
import { CapLabel } from "@/components/ui/cap-label";
import type { BackgroundTask } from "@/src/core";

const HEADLINE = {
	video: { done: "Video ready", error: "Video not prepared" },
	language: { done: "Language added", error: "Language not added" },
} as const;

export function TaskNotice() {
	const { tasks } = useBackgroundTasks();
	const onTasksPage = usePathname() === "/tasks";
	const { busy, problem, run } = useTaskRun();
	const finished = tasks.filter((task) => task.status !== "running" && !task.dismissed);
	if (onTasksPage || finished.length === 0) return null;
	return (
		<div
			data-testid="task-notice"
			className="fixed inset-e-4 top-16 z-40 flex w-[min(22rem,calc(100vw-2rem))] flex-col gap-2"
			role="status"
			aria-live="polite"
		>
			{finished.map((task) => (
				<FinishedTask
					key={task.id}
					task={task}
					busy={busy === task.id}
					problem={problem?.id === task.id ? problem.text : null}
					run={(work) => void run(task.id, work)}
				/>
			))}
		</div>
	);
}

interface FinishedTaskProps {
	task: BackgroundTask;
	busy: boolean;
	problem: string | null;
	run: (work: () => Promise<unknown>) => void;
}

function FinishedTask({ task, busy, problem, run }: FinishedTaskProps) {
	const done = task.status === "done";
	const dismiss = () => dismissTask(task.id);
	const details = [done ? task.note : task.error, problem].filter(Boolean);
	return (
		<div className="lanna-toast-in relative rounded-lg bg-card py-3 ps-4 pe-11 shadow-raise-hi">
			<p className="flex items-center gap-1.5 text-xs font-medium text-pretty text-ink-3">
				{done && <CheckIcon className="size-3.5 shrink-0 text-teal-2" />}
				<CapLabel>{HEADLINE[task.kind][done ? "done" : "error"]}</CapLabel>
			</p>
			<p className="mt-0.5 truncate text-sm font-medium text-foreground" title={task.title}>
				{task.title}
			</p>
			{details.map((detail) => (
				<p key={detail} className="mt-0.5 text-xs text-pretty text-ink-3">
					{detail}
				</p>
			))}
			<div className="mt-2 flex gap-4 text-sm">
				<TaskFollowUp
					task={task}
					busy={busy}
					run={run}
					forget={dismiss}
					onOpen={() => run(dismiss)}
					className="q-hit font-medium text-primary hover:underline disabled:opacity-50"
				/>
			</div>
			<button
				type="button"
				onClick={() => run(dismiss)}
				disabled={busy}
				aria-label={`Dismiss ${task.title}`}
				className="q-hit absolute inset-e-2 top-2 rounded-md p-1.5 text-ink-3 transition-colors hover:bg-well hover:text-foreground disabled:opacity-50"
			>
				<XIcon className="size-3.5" />
			</button>
		</div>
	);
}
