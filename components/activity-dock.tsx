"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { useServerEvent, useServerResync } from "@/components/server-events";

export interface FeedTask {
	id: string;
	kind: "video" | "language";
	title: string;
	step: string;
	status: "running" | "done" | "error";
	startedAt: number;
	finishedAt?: number;
	dismissed?: boolean;
	href?: string;
	error?: string;
	retry?: { label: string; url: string; transcribe: boolean };
	language?: { id: string; english: string };
	note?: string;
}

export interface ActivityFeed {
	tasks: FeedTask[];
}

export interface ActivityBlob {
	id: string;
	kind: FeedTask["kind"];
	title: string;
	startedAt: number;
	activity: string;
}

const EMPTY_FEED: ActivityFeed = { tasks: [] };

const ActivityContext = createContext<{ feed: ActivityFeed; refresh: () => void }>({
	feed: EMPTY_FEED,
	refresh: () => {},
});

export function ActivityProvider({ children }: { children: React.ReactNode }) {
	const [feed, setFeed] = useState<ActivityFeed>(EMPTY_FEED);
	const [nonce, setNonce] = useState(0);
	const refresh = useCallback(() => setNonce((value) => value + 1), []);
	const refreshRef = useRef(refresh);
	refreshRef.current = refresh;
	const debounceRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

	useEffect(() => {
		let alive = true;
		void (async () => {
			try {
				const response = await fetch("/api/activity");
				if (response.ok) {
					const data = (await response.json()) as Partial<ActivityFeed>;
					if (alive) setFeed({ tasks: data.tasks ?? [] });
				}
			} catch {
				// Transport blip: keep the last feed.
			}
		})();
		return () => {
			alive = false;
		};
	}, [nonce]);

	const scheduleAnnouncedFetch = () => {
		if (debounceRef.current) clearTimeout(debounceRef.current);
		debounceRef.current = setTimeout(() => {
			debounceRef.current = undefined;
			refreshRef.current();
		}, 250);
	};
	useServerEvent("activity-changed", scheduleAnnouncedFetch);
	useServerResync(() => refreshRef.current());

	useEffect(() => {
		const onVisibility = () => {
			if (document.visibilityState === "visible") setNonce((value) => value + 1);
		};
		document.addEventListener("visibilitychange", onVisibility);
		return () => document.removeEventListener("visibilitychange", onVisibility);
	}, []);

	useEffect(
		() => () => {
			if (debounceRef.current) clearTimeout(debounceRef.current);
		},
		[],
	);

	return <ActivityContext.Provider value={{ feed, refresh }}>{children}</ActivityContext.Provider>;
}

export function useActivity(): { feed: ActivityFeed; refresh: () => void } {
	return useContext(ActivityContext);
}

export function toBlobs(feed: ActivityFeed): ActivityBlob[] {
	return feed.tasks
		.filter((task) => task.status === "running")
		.map((task) => ({
			id: task.id,
			kind: task.kind,
			title: task.title,
			startedAt: task.startedAt,
			activity: task.step,
		}))
		.sort((left, right) => left.startedAt - right.startedAt);
}

export function formatElapsed(ms: number): string {
	const seconds = Math.max(0, Math.floor(ms / 1000));
	if (seconds < 60) return `${seconds}s`;
	const minutes = Math.floor(seconds / 60);
	if (minutes < 60) return `${minutes}m ${String(seconds % 60).padStart(2, "0")}s`;
	return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, "0")}m`;
}
