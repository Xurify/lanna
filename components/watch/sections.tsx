"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { LoaderCircleIcon, RepeatIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { CapLabel } from "@/components/ui/cap-label";
import { QUIET, SECONDARY, SMALL } from "@/components/ui/learn-buttons";
import { GapDrill, type GapOutcome } from "@/components/watch/gap-drill";
import {
	formatClock,
	sectionReps,
	type GapResult,
	type SectionsRecord,
	type StudySection,
	type VideoRecord,
} from "@/src/core";

export interface StudySectionsState {
	record: SectionsRecord | null | undefined;
	busy: boolean;
	error: string | null;
	find: (force: boolean) => Promise<void>;
}

export function useStudySections(videoId: string, enabled: boolean): StudySectionsState {
	const [record, setRecord] = useState<SectionsRecord | null | undefined>(undefined);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);

	useEffect(() => {
		if (!enabled) {
			setRecord(null);
			return;
		}
		let live = true;
		setRecord(undefined);
		setError(null);
		void fetch(`/api/watch/sections?id=${encodeURIComponent(videoId)}`)
			.then((response) => (response.ok ? response.json() : { sections: null }))
			.then((body: { sections: SectionsRecord | null }) => {
				if (live) setRecord(body.sections);
			})
			.catch(() => {
				if (live) setRecord(null);
			});
		return () => {
			live = false;
		};
	}, [videoId, enabled]);

	const find = useCallback(
		async (force: boolean) => {
			setBusy(true);
			setError(null);
			try {
				const response = await fetch("/api/watch/sections", {
					method: "POST",
					headers: { "content-type": "application/json" },
					body: JSON.stringify({ action: "find", videoId, force }),
				});
				const body = (await response.json()) as { sections?: SectionsRecord; message?: string };
				if (!response.ok || !body.sections) throw new Error(body.message ?? `HTTP ${response.status}`);
				setRecord(body.sections);
			} catch (errorValue) {
				setError(errorValue instanceof Error ? errorValue.message : String(errorValue));
			} finally {
				setBusy(false);
			}
		},
		[videoId],
	);

	return { record, busy, error, find };
}

export function StudySections({
	video,
	canFind,
	state,
}: {
	video: VideoRecord;
	canFind: boolean;
	state: StudySectionsState;
}) {
	const [drilling, setDrilling] = useState<number | null>(null);
	const record = state.record;

	useEffect(() => {
		setDrilling(null);
	}, [video.id]);

	if (record === undefined) return null;
	const activeSection = drilling !== null ? record?.sections[drilling] : undefined;

	return (
		<section className="mt-7" data-testid="watch-sections">
			<div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
				<h2 className="font-ui text-sm font-[600] text-foreground">Study sections</h2>
				{record && (
					<button
						type="button"
						disabled={state.busy || !canFind}
						onClick={() => void state.find(true)}
						className={cn(QUIET, SMALL, "-mr-2")}
						data-testid="watch-sections-again"
					>
						{state.busy ? (
							<LoaderCircleIcon className="size-3.5 animate-spin" />
						) : (
							<RepeatIcon className="size-3.5" strokeWidth={1.6} />
						)}
						<CapLabel>Refresh</CapLabel>
					</button>
				)}
			</div>
			{activeSection && drilling !== null ? (
				<SectionDrill
					key={drilling}
					video={video}
					section={activeSection}
					index={drilling}
					onBack={() => setDrilling(null)}
				/>
			) : record ? (
				<>
					<ol
						className="mt-2.5 divide-y divide-border/60 overflow-hidden rounded-xl border bg-card"
						data-testid="watch-sections-list"
					>
						{record.sections.map((section, index) => (
							<li
								key={`${section.from}-${section.to}`}
								className="flex items-center gap-4 px-4 py-3"
								data-testid="watch-section"
							>
								<span className="min-w-0 flex-1">
									<span className="block font-ui text-[15px] font-[600] text-foreground">{section.title}</span>
									{section.why && <span className="mt-0.5 block font-prose text-sm text-ink-2">{section.why}</span>}
									<span className="mt-0.5 block font-prose text-xs text-ink-3">
										{span(video, section)} · {section.focus.length === 1 ? "1 word" : `${section.focus.length} words`}
									</span>
								</span>
								<button
									type="button"
									onClick={() => setDrilling(index)}
									className={cn(SECONDARY, SMALL, "shrink-0")}
									data-testid="watch-section-practice"
								>
									Practice
								</button>
							</li>
						))}
					</ol>
					{record.linesShown < video.segments.length && (
						<p className="mt-2 font-prose text-xs text-ink-3">
							Based on the first {record.linesShown} of {video.segments.length} lines.
						</p>
					)}
				</>
			) : (
				<div className="mt-2.5 flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card px-4 py-3.5">
					<p className="min-w-0 flex-1 font-prose text-sm text-muted-foreground">
						Pick up to three hard stretches to drill by typing each missing word.
					</p>
					<button
						type="button"
						disabled={state.busy || !canFind}
						onClick={() => void state.find(false)}
						className={cn(SECONDARY, SMALL, "shrink-0")}
						data-testid="watch-sections-find"
					>
						{state.busy && <LoaderCircleIcon className="size-3.5 animate-spin" />}
						<CapLabel>{state.busy ? "Finding…" : "Find sections"}</CapLabel>
					</button>
				</div>
			)}
			{state.error && (
				<p className="mt-2 font-prose text-sm text-miss" role="alert">
					{state.error}
				</p>
			)}
		</section>
	);
}

function span(video: VideoRecord, section: StudySection): string {
	const findLine = (index: number) => video.segments.find((segment) => segment.i === index);
	const startLine = findLine(section.from);
	const endLine = findLine(section.to);
	return startLine && endLine ? `${formatClock(startLine.start)}–${formatClock(endLine.end)}` : "";
}

function SectionDrill({
	video,
	section,
	index,
	onBack,
}: {
	video: VideoRecord;
	section: StudySection;
	index: number;
	onBack: () => void;
}) {
	const reps = useMemo(() => sectionReps(video, section), [video, section]);
	const save = async (results: GapResult[], activeMs: number): Promise<GapOutcome> => {
		const response = await fetch("/api/watch/sections", {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify({
				action: "finish",
				videoId: video.id,
				section: index,
				results,
				activeMs,
				tz: new Date().getTimezoneOffset(),
			}),
		});
		const body = (await response.json()) as GapOutcome & { message?: string };
		if (!response.ok) throw new Error(body.message ?? `HTTP ${response.status}`);
		return body;
	};
	return (
		<GapDrill
			title={section.title}
			lang={video.lang}
			reps={reps}
			onSave={save}
			onBack={onBack}
			backLabel="Back to sections"
			testid="watch-section"
		/>
	);
}
