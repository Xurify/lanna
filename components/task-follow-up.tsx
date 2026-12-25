"use client";

import { useState } from "react";
import Link from "next/link";
import { useBackgroundTasks } from "@/components/background-tasks";
import { addLanguage, switchLanguage } from "@/components/switch-language";
import { prepareAgain } from "@/components/task-actions";
import type { BackgroundTask } from "@/src/core";

export function useTaskRun() {
	const { refresh } = useBackgroundTasks();
	const [busy, setBusy] = useState<string | null>(null);
	const [problem, setProblem] = useState<{ id: string; text: string } | null>(null);
	const run = async (id: string, work: () => Promise<unknown>) => {
		setBusy(id);
		setProblem(null);
		try {
			await work();
		} catch (error) {
			setProblem({ id, text: error instanceof Error ? error.message : String(error) });
		}
		setBusy(null);
		refresh();
	};
	return { busy, problem, run };
}

interface TaskFollowUpProps {
	task: BackgroundTask;
	busy: boolean;
	className: string;
	run: (work: () => Promise<unknown>) => void;
	forget: () => Promise<unknown>;
	onOpen?: () => void;
}

export function TaskFollowUp({ task, busy, className, run, forget, onOpen }: TaskFollowUpProps) {
	const { href, language, retry } = task;
	const button = (label: string, work: () => Promise<unknown>) => (
		<button type="button" disabled={busy} onClick={() => run(work)} className={className}>
			{label}
		</button>
	);
	if (task.status === "done") {
		return (
			<>
				{href && (
					<Link href={href} onClick={onOpen} className={className}>
						Open
					</Link>
				)}
				{language && button(`Switch to ${language.english}`, () => switchLanguage(language.id, language.english))}
			</>
		);
	}
	return (
		<>
			{language &&
				button("Try again", async () => {
					await forget();
					await addLanguage(language.id);
				})}
			{retry && button(retry.label, async () => (await prepareAgain(retry)) && (await forget()))}
		</>
	);
}
