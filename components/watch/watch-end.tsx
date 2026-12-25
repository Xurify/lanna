"use client";
import { useEffect, useMemo } from "react";
import Link from "next/link";
import { PRIMARY, SECONDARY } from "@/components/ui/learn-buttons";
import { endEnterBlocked, EnterHint, NotSaved, PracticeTime, Stat, Stats, TaskEnd } from "@/components/task-frame";
import { QIcon } from "@/components/quiet/icon";
import { useActiveLanguage } from "@/components/speech";
import { listeningSpeed, type SegmentStat, type VideoRecord, type WatchMode, sentenceTargets } from "@/src/core";
import { SourcesNote } from "@/components/sources/sources-note";
import { type Outcome, SentenceStep } from "./watch-shared";

export function End({
	failed,
	refused,
	onRetrySave,
	video,
	stats,
	outcome,
	practiceMs,
	saving,
	mode,
	tapped,
	onAgain,
	onShelf,
}: {
	video: VideoRecord;
	stats: SegmentStat[];
	outcome: Outcome | null;
	practiceMs: number | null;
	saving: boolean;
	failed: boolean;
	refused: boolean;
	onRetrySave: () => void;
	mode: WatchMode;
	tapped: string[];
	onAgain: () => void;
	onShelf: () => void;
}) {
	const lang = useActiveLanguage();
	const speed = listeningSpeed(stats);
	const targets = useMemo(() => sentenceTargets(video, tapped), [video, tapped]);
	const judged = stats.length;
	useEffect(() => {
		const onKey = (e: KeyboardEvent) => {
			if (e.key === "Enter" && outcome && !endEnterBlocked(e)) {
				e.preventDefault();
				onShelf();
			}
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, [outcome, onShelf]);
	const total = outcome?.total ?? video.questions.length;
	const gotFirst = outcome?.gotFirst ?? stats.filter((s) => s.got === "first").length;
	return (
		<TaskEnd
			testId="watch-end"
			hint={
				failed ? (
					<NotSaved onRetry={onRetrySave} busy={saving} refused={refused} />
				) : (
					<EnterHint>for another video</EnterHint>
				)
			}
			actions={
				<>
					<Link href="/" className={SECONDARY}>
						Today
					</Link>
					<button type="button" onClick={onAgain} className={SECONDARY}>
						Watch again
					</button>
					<button type="button" onClick={onShelf} className={PRIMARY} data-testid="watch-shelf-button">
						Pick another video
					</button>
				</>
			}
		>
			<p className="q-date flex items-center gap-1.5">
				<QIcon name="play" className="text-teal" />
				Watch · done
			</p>
			<h1 className="q-title mt-1.5">{outcome?.rewatch ? "Watched again!" : "Watched!"}</h1>
			<p className="q-line dim mt-2" lang={lang?.code}>
				{video.title}
			</p>
			{outcome?.comparison && (
				<p className="q-line mt-3">
					On the same {outcome.comparison.total === 1 ? "clip" : "clips"}, you marked {outcome.comparison.before} of{" "}
					{outcome.comparison.total} understood on first listen at the start and {outcome.comparison.after} of{" "}
					{outcome.comparison.total} today.
				</p>
			)}
			<PracticeTime
				ms={practiceMs}
				how="Counted while the video played, and while you answered with no pause over 90 seconds."
			/>
			<Stats className="mt-7 max-w-none">
				<Stat
					label="XP"
					value={saving || !outcome ? null : failed ? (refused ? "Not counted" : "Not counted yet") : `+${outcome.xp}`}
					ink={failed ? "text-ink-3" : "text-teal-2"}
				/>
				<Stat
					label={mode === "step" ? "Got the first time" : "Lines"}
					value={
						mode === "step" ? (judged ? `${gotFirst} of ${judged}` : "None judged") : String(video.segments.length)
					}
				/>
				<Stat
					label="Questions right"
					value={outcome ? (total ? `${outcome.correct} of ${total}` : "None asked") : null}
				/>
			</Stats>
			{mode === "step" && judged > 0 && (
				<p className="mt-3 font-prose text-[13px] text-ink-3" data-testid="watch-speed">
					{speed.wpmFirst !== null
						? `On the lines you got the first time, the speech ran at ${speed.wpmFirst} words a minute`
						: "You got no line on the first listen this time"}
					{speed.wpmAll ? `; the whole video runs at ${speed.wpmAll}` : ""}. You got{" "}
					{Math.round(speed.shareFirst * 100)}% the first time
					{outcome && outcome.missed > 0 ? `, ${outcome.missed} not yet` : ""}.
				</p>
			)}
			{outcome && (
				<p className="mt-2 font-prose text-[13px] text-ink-3">
					{outcome.queued.length > 0
						? `${outcome.queued.length} word${outcome.queued.length === 1 ? "" : "s"} added to Review. `
						: ""}
					The app counts {Math.round(video.coverage * 100)}% of this video's words as known. That is its estimate, not a
					measure of what you understood.
				</p>
			)}
			{targets.length > 0 && <SentenceStep videoId={video.id} targets={targets} />}
			<SourcesNote feature="watch" className="mt-14" />
		</TaskEnd>
	);
}
