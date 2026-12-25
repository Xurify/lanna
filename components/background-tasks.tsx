"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { useServerRefresh } from "@/components/server-events";
import type { BackgroundTask } from "@/src/core";

export const TASK_NAME: Record<BackgroundTask["kind"], string> = {
	video: "Video preparation",
	language: "Adding a language",
};

interface BackgroundTasks {
	tasks: BackgroundTask[];
	refresh: () => void;
}

const Tasks = createContext<BackgroundTasks>({ tasks: [], refresh: () => {} });

export function BackgroundTasksProvider({ children }: { children: ReactNode }) {
	const [tasks, setTasks] = useState<BackgroundTask[]>([]);
	const refresh = useCallback(() => {
		fetch("/api/activity")
			.then((response) => (response.ok ? (response.json() as Promise<{ tasks: BackgroundTask[] }>) : null))
			.then((feed) => feed && setTasks(feed.tasks))
			.catch(() => {});
	}, []);
	useEffect(refresh, [refresh]);
	useServerRefresh("activity-changed", refresh, { alwaysOnReconnect: true });
	const value = useMemo(() => ({ tasks, refresh }), [tasks, refresh]);
	return <Tasks value={value}>{children}</Tasks>;
}

export function useBackgroundTasks(): BackgroundTasks {
	return useContext(Tasks);
}

export function runningTasks(tasks: readonly BackgroundTask[]): BackgroundTask[] {
	return tasks.filter((task) => task.status === "running").sort((left, right) => left.startedAt - right.startedAt);
}

export function formatElapsed(milliseconds: number): string {
	const total = Math.max(0, Math.floor(milliseconds / 1000));
	const [hours, minutes, seconds] = [Math.floor(total / 3600), Math.floor(total / 60) % 60, total % 60];
	const padded = (value: number) => String(value).padStart(2, "0");
	if (hours > 0) return `${hours}h ${padded(minutes)}m`;
	return minutes > 0 ? `${minutes}m ${padded(seconds)}s` : `${seconds}s`;
}
