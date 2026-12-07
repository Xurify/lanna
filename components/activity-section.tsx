"use client";

import Link from "next/link";
import { cn } from "@/lib/utils";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIcon, ClapperboardIcon, GlobeIcon, SquareIcon } from "lucide-react";
import {
	formatElapsed,
	toBlobs,
	useActivity,
	type ActivityBlob,
	type ActivityFeed,
	type FeedTask,
} from "@/components/activity-dock";

function useNow(active: boolean): number {
	const [now, setNow] = useState(() => Date.now());
	useEffect(() => {
		if (!active) return;
		const timer = setInterval(() => setNow(Date.now()), 1000);
		return () => clearInterval(timer);
	}, [active]);
	return now;
}

const TASK_VIEW: Record<FeedTask["kind"], { icon: typeof GlobeIcon; label: string }> = {
	language: { icon: GlobeIcon, label: "Adding a language" },
	video: { icon: ClapperboardIcon, label: "Video preparation" },
};

type AbortState = "pending" | "failed";

export function ActivitySection({ feed: feedProp }: { feed?: ActivityFeed }) {
	const context = useActivity();
	const feed = feedProp ?? context.feed;
	const refresh = context.refresh;
	const blobs = useMemo(() => toBlobs(feed), [feed]);
	const [abortStates, setAbortStates] = useState<Record<string, AbortState>>({});
	const now = useNow(blobs.length > 0);
	const abortRef = useRef({ refresh, setAbortStates });
	abortRef.current = { refresh, setAbortStates };

	const abort = useCallback(async (blob: ActivityBlob) => {
		const { setAbortStates: set } = abortRef.current;
		set((states) => ({ ...states, [blob.id]: "pending" }));
		try {
			const response = await fetch("/api/activity/abort", {
				method: "POST",
				headers: { "content-type": "application/json" },
				body: JSON.stringify({ kind: "task", id: blob.id }),
			});
			if (!response.ok) {
				if (response.status === 404 || response.status === 409) {
					abortRef.current.refresh();
					set((states) => {
						const { [blob.id]: _drop, ...rest } = states;
						return rest;
					});
					return;
				}
				throw new Error(String(response.status));
			}
			abortRef.current.refresh();
		} catch {
			set((states) => ({ ...states, [blob.id]: "failed" }));
		}
	}, []);

	return (
		<section data-testid="activity-section" className="border-t border-border px-3 pb-3 pt-2.5">
			<div
				className={cn(
					"flex h-5 items-center gap-1.5 px-2.5 text-xs font-bold text-muted-foreground",
					blobs.length > 0 && "mb-1",
				)}
			>
				<ActivityIcon className="size-3" />
				Background
				{feed.tasks.length > 0 && (
					<Link
						href="/tasks"
						className="ml-auto font-medium text-primary hover:underline"
						data-testid="activity-all-tasks"
					>
						All tasks
					</Link>
				)}
			</div>
			{blobs.length > 0 && (
				<div className="flex max-h-[40dvh] flex-col gap-1 overflow-y-auto">
					{blobs.map((blob) => (
						<ActivityBlobRow
							key={blob.id}
							blob={blob}
							now={now}
							abortState={abortStates[blob.id]}
							onAbort={() => void abort(blob)}
						/>
					))}
				</div>
			)}
		</section>
	);
}

function ActivityBlobRow({
	blob,
	now,
	abortState,
	onAbort,
}: {
	blob: ActivityBlob;
	now: number;
	abortState: AbortState | undefined;
	onAbort: () => void;
}) {
	const { icon: Icon, label } = TASK_VIEW[blob.kind];
	const [confirming, setConfirming] = useState(false);

	return (
		<div
			data-testid="activity-blob-task"
			className="flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs transition-colors hover:bg-accent"
		>
			<Link href="/tasks" className="flex min-w-0 flex-1 items-center gap-2 text-left" data-testid="activity-task-link">
				<Icon className="size-3.5 shrink-0 text-muted-foreground" />
				<span className="min-w-0 flex-1">
					<span className="block truncate font-medium text-card-foreground">{blob.title}</span>
					{blob.activity ? (
						<span className="block truncate text-muted-foreground" title={blob.activity}>
							{blob.activity}
						</span>
					) : (
						<span className="block truncate text-muted-foreground/80">{label}</span>
					)}
				</span>
				<span className="flex shrink-0 items-center gap-2 tabular-nums text-muted-foreground">
					<span data-testid="activity-blob-elapsed">{formatElapsed(now - blob.startedAt)}</span>
				</span>
			</Link>
			{confirming ? (
				<span className="flex shrink-0 items-center gap-1" data-testid="activity-abort-confirm">
					<button
						type="button"
						data-testid="activity-abort-yes"
						onClick={() => {
							setConfirming(false);
							onAbort();
						}}
						disabled={abortState === "pending"}
						className="h-7 rounded-md bg-miss-soft px-2 font-medium text-miss transition-colors hover:bg-miss hover:text-white disabled:opacity-50 pointer-coarse:h-11 pointer-coarse:px-3"
					>
						Stop?
					</button>
					<button
						type="button"
						data-testid="activity-abort-cancel"
						onClick={() => setConfirming(false)}
						className="h-7 rounded-md px-1.5 text-muted-foreground transition-colors hover:bg-well hover:text-foreground pointer-coarse:h-11 pointer-coarse:px-2.5"
					>
						Cancel
					</button>
				</span>
			) : (
				<button
					type="button"
					data-testid="activity-abort"
					onClick={() => setConfirming(true)}
					disabled={abortState === "pending"}
					title={abortState === "failed" ? "Couldn't stop it — click to try again" : "Stop this background work"}
					aria-label={`End ${label} in ${blob.title}`}
					className={cn(
						"flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive disabled:opacity-50 pointer-coarse:size-11",
						abortState === "failed" && "text-miss",
					)}
				>
					<SquareIcon className="size-3" />
				</button>
			)}
		</div>
	);
}
