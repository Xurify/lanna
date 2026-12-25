"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { CheckIcon, LoaderCircleIcon, SquareIcon, XIcon } from "lucide-react";
import { TASK_NAME, formatElapsed, runningTasks, useBackgroundTasks } from "@/components/background-tasks";
import { EmptyState } from "@/components/quiet/empty-state";
import { SidebarToggle } from "@/components/sidebar";
import { useActiveLanguage } from "@/components/speech";
import { clearFinishedTasks, removeTask, stopTask } from "@/components/task-actions";
import { TaskFollowUp, useTaskRun } from "@/components/task-follow-up";
import { TodayLink } from "@/components/today-link";
import type { BackgroundTask } from "@/src/core";

export function TasksPage() {
	const { tasks } = useBackgroundTasks();
	const { busy, problem, run } = useTaskRun();
	const running = runningTasks(tasks);
	const finished = tasks
		.filter((task) => task.status !== "running")
		.sort((left, right) => (right.finishedAt ?? 0) - (left.finishedAt ?? 0));

	return (
		<div className="relative min-h-dvh bg-background">
			<div className="lanna-drag absolute inset-x-0 top-0 h-13" aria-hidden="true" />
			<header className="sticky top-0 z-10 flex items-center gap-2 bg-background px-3 py-2">
				<SidebarToggle />
			</header>
			<main className="mx-auto w-full max-w-3xl px-5 pb-20" data-testid="tasks">
				<TodayLink />
				<h1 className="mt-3 text-[34px] leading-[1.15] font-semibold tracking-[-0.028em] text-foreground">Tasks</h1>
				<p className="q-line dim mt-2 max-w-2xl">
					Preparing a video or adding a language runs here, so you can leave the page. Finished work stays until you
					remove it.
				</p>

				{tasks.length === 0 && (
					<EmptyState
						className="mt-8"
						testid="tasks-empty"
						title="No tasks yet"
						action={
							<Link href="/watch" className="q-btn primary">
								Prepare a video
							</Link>
						}
					>
						<p>Prepare a video or add a language, and it shows up here.</p>
					</EmptyState>
				)}

				{running.length > 0 && (
					<TaskList title="Running" count={running.length}>
						{running.map((task) => (
							<TaskRow key={task.id} task={task} line={task.step}>
								<button
									type="button"
									disabled={busy === task.id}
									onClick={() => void run(task.id, () => stopTask(task.id))}
									className="q-btn ghost"
								>
									<SquareIcon className="q-ico size-3" />
									Stop
								</button>
							</TaskRow>
						))}
					</TaskList>
				)}

				{finished.length > 0 && (
					<>
						<TaskList title="Finished" count={finished.length}>
							{finished.map((task) => (
								<TaskRow
									key={task.id}
									task={task}
									line={task.status === "done" ? (task.note ?? "Ready") : (task.error ?? "Failed")}
								>
									<TaskFollowUp
										task={task}
										busy={busy === task.id}
										run={(work) => void run(task.id, work)}
										forget={() => removeTask(task.id)}
										className="q-btn sec"
									/>
									<button
										type="button"
										disabled={busy === task.id}
										onClick={() => void run(task.id, () => removeTask(task.id))}
										aria-label={`Remove ${task.title}`}
										className="q-btn ghost"
									>
										<XIcon className="q-ico size-3.5" />
									</button>
								</TaskRow>
							))}
						</TaskList>
						{problem && (
							<p className="q-line dim mt-3" role="status">
								{problem.text}
							</p>
						)}
						<button type="button" onClick={() => void run("all", clearFinishedTasks)} className="q-btn ghost mt-3">
							Clear finished
						</button>
					</>
				)}
			</main>
		</div>
	);
}

function TaskList({ title, count, children }: { title: string; count: number; children: ReactNode }) {
	return (
		<>
			<h2 className="q-sh mt-8">
				{title}
				<small>{count}</small>
			</h2>
			<ul className="flex flex-col gap-2">{children}</ul>
		</>
	);
}

const STATUS_ICON = {
	running: <LoaderCircleIcon className="size-4 shrink-0 animate-spin text-ink-3" />,
	done: <CheckIcon className="size-4 shrink-0 text-teal-2" />,
	error: <XIcon className="size-4 shrink-0 text-miss" />,
};

function TaskRow({ task, line, children }: { task: BackgroundTask; line: string; children: ReactNode }) {
	const language = useActiveLanguage();
	return (
		<li className="q-card flex items-center gap-3 px-4 py-3 max-sm:flex-wrap">
			{STATUS_ICON[task.status]}
			<span className="min-w-0 flex-1">
				<span
					className="block truncate font-ui text-[15px] font-semibold text-foreground"
					lang={task.kind === "video" ? language?.code : undefined}
					title={task.title}
				>
					{task.title}
				</span>
				<span className="block font-prose text-[13px] text-ink-3">
					{TASK_NAME[task.kind]} · {line}
					{task.finishedAt !== undefined && <> · took {formatElapsed(task.finishedAt - task.startedAt)}</>}
				</span>
			</span>
			<span className="flex shrink-0 items-center gap-1 max-sm:ms-auto">{children}</span>
		</li>
	);
}
