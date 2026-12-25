"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { cn } from "@/lib/utils";
import { FormDialog } from "@/components/ui/form-dialog";
import { Poster } from "@/components/watch/thumb";
import { Known } from "@/components/watch/video-card";
import { coverageKind, formatClock, type VideoLibraryEntry, type WatchState } from "@/src/core";

function inPickOrder(library: VideoLibraryEntry[], current: string | null): VideoLibraryEntry[] {
	const rest = [...library].reverse().filter((v) => v.id !== current);
	return [
		...library.filter((v) => v.id === current),
		...rest.filter((v) => v.watches === 0),
		...rest.filter((v) => v.watches > 0),
	];
}

export function ChooseVideo({
	current,
	onClose,
	onChosen,
}: {
	current: string | null;
	onClose: () => void;
	onChosen: (id: string) => void;
}) {
	const [library, setLibrary] = useState<VideoLibraryEntry[] | null>(null);
	const [failed, setFailed] = useState(false);
	const [saving, setSaving] = useState<string | null>(null);

	useEffect(() => {
		void fetch(`/api/watch?tz=${new Date().getTimezoneOffset()}`)
			.then((r) => {
				if (!r.ok) throw new Error(String(r.status));
				return r.json() as Promise<WatchState>;
			})
			.then((w) => setLibrary(inPickOrder(w.library, current)))
			.catch(() => setFailed(true));
	}, [current]);

	const choose = (id: string) => {
		if (id === current) return onChosen(id);
		setSaving(id);
		setFailed(false);
		void fetch("/api/watch", {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify({ action: "choose", videoId: id, tz: new Date().getTimezoneOffset() }),
		})
			.then((r) => {
				if (!r.ok) throw new Error(String(r.status));
				onChosen(id);
			})
			.catch(() => {
				setSaving(null);
				setFailed(true);
			});
	};

	return (
		<FormDialog
			title="What to watch today"
			onClose={onClose}
			testid="choose-video"
			className="max-h-[85vh] max-w-[560px]"
			bodyClass="px-1 sm:px-3"
			actions={
				<Link href="/watch" className="q-btn sec" data-testid="choose-video-find">
					Find more in Media
				</Link>
			}
		>
			<p className="mb-2 px-3 text-sm text-pretty text-ink-3">Pick one to start it. It stays in today’s plan.</p>
			{failed && (
				<p className="mx-3 mb-2 rounded-lg bg-miss-soft px-3 py-2 text-[13.5px]" role="alert">
					That did not work. Check that Lanna is still running, then try again.
				</p>
			)}
			{!library && !failed && (
				<ul aria-hidden="true">
					{[0, 1, 2].map((i) => (
						<li key={i} className="mx-3 my-2 h-[54px] animate-pulse rounded-lg bg-well" />
					))}
				</ul>
			)}
			{library && library.length === 0 && (
				<p className="px-3 py-4 text-[14px] text-ink-2">There are no videos in your library yet. Add one in Media.</p>
			)}
			{library && library.length > 0 && (
				<ul data-testid="choose-video-list">
					{library.map((v) => {
						const kind = coverageKind(v);
						const isCurrent = v.id === current;
						return (
							<li key={v.id}>
								<button
									type="button"
									disabled={saving !== null}
									aria-current={isCurrent ? "true" : undefined}
									autoFocus={isCurrent}
									onClick={() => choose(v.id)}
									data-testid="choose-video-item"
									className={cn(
										"lanna-press flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left hover:bg-well disabled:opacity-60",
										isCurrent && "bg-teal-wash hover:bg-teal-wash",
									)}
								>
									<Poster id={v.id} watched={v.watches > 0} className="w-24 shrink-0 rounded-md" />
									<span className="min-w-0 flex-1">
										<span className="line-clamp-2 text-[14px] font-[550] text-foreground" title={v.title}>
											{v.title}
										</span>
										{isCurrent && (
											<span className="mt-0.5 block text-[12px] font-[550] text-teal-2">In today&apos;s plan</span>
										)}
										<span className="mt-0.5 block truncate text-[12.5px] text-ink-3">
											<span className="q-num">{formatClock(v.durationSec)}</span>
											{" · "}
											{kind === "none" ? (
												"other-language captions"
											) : (
												<Known coverage={v.coverage} about={kind === "estimated"} />
											)}
											{v.watches > 0 ? ` · watched ${v.watches}×` : ""}
										</span>
									</span>
									{saving === v.id && <span className="shrink-0 text-[12px] text-ink-3">Opening…</span>}
								</button>
							</li>
						);
					})}
				</ul>
			)}
		</FormDialog>
	);
}
