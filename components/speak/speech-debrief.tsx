"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import { CheckIcon, PlayIcon, PlusIcon, SquareIcon, Volume2Icon } from "lucide-react";
import { cn } from "@/lib/utils";
import { foldDiacritics, type FlowSummary, type PassDelta, type SpeechDebrief, type SpeechRepair } from "@/src/core";
import { QIcon } from "@/components/quiet/icon";
import { CapLabel } from "@/components/ui/cap-label";
import { SECONDARY, SMALL } from "@/components/ui/learn-buttons";
import { PLAY_ROW, SentenceRow, SentenceRows } from "@/components/task-frame";
import { markAudioInline } from "@/components/audio-unlock";
import { speak } from "@/components/speech";

export interface TargetWordChip {
	label: string;
	gloss?: string;
	hit: boolean;
}

interface SpeechDebriefProps {
	eyebrow: string;
	wpm: number;
	activeSec: number;
	xp: number;
	flow: FlowSummary | null;
	audioUrl?: string | null;
	targets: readonly TargetWordChip[];
	transcript: string;
	transcribeError?: string;
	debrief: SpeechDebrief | null;
	delta?: PassDelta | null;
	lang?: string;
	transcriptTestId?: string;
}

function clockOf(seconds: number): string {
	const safe = Math.max(0, Math.round(seconds));
	return `${Math.floor(safe / 60)}:${String(safe % 60).padStart(2, "0")}`;
}

function formatPause(ms: number): string {
	if (ms <= 0) return "0.0 s";
	return `${(ms / 1000).toFixed(1)} s`;
}

function renderHighlightedTranscript(
	transcript: string,
	targets: readonly TargetWordChip[],
	lang?: string,
): React.ReactNode {
	const hitWords = targets
		.filter((target) => target.hit)
		.map((target) => foldDiacritics(target.label.toLocaleLowerCase(lang)));
	if (hitWords.length === 0) return transcript;

	const tokens = transcript.split(/([\p{L}\p{N}]+)/gu);
	return tokens.map((part, index) => {
		if (!part || !/^[\p{L}\p{N}]+$/u.test(part)) return <span key={index}>{part}</span>;
		const folded = foldDiacritics(part.toLocaleLowerCase(lang));
		const matched = hitWords.some(
			(target) => folded === target || (target.length >= 4 && folded.startsWith(target.slice(0, -1))),
		);
		if (!matched) return <span key={index}>{part}</span>;
		return (
			<span key={index} className="rounded-[5px] bg-well-2 px-1.5 py-0.5 font-[550] text-foreground">
				{part}
			</span>
		);
	});
}

function DeltaPill({ label, positive }: { label: string; positive: boolean }) {
	return (
		<span
			className={cn(
				"inline-flex items-center rounded-md px-2 py-0.5 font-ui text-xs font-[550] tabular-nums",
				positive ? "bg-teal-wash text-teal-2" : "bg-well text-ink-3",
			)}
		>
			{label}
		</span>
	);
}

function FlowTimeline({ flow, audioUrl }: { flow: FlowSummary; audioUrl?: string | null }) {
	const audioRef = useRef<HTMLAudioElement | null>(null);
	const [playingPause, setPlayingPause] = useState(false);

	useEffect(
		() => () => {
			if (audioRef.current) {
				audioRef.current.pause();
				audioRef.current = null;
			}
		},
		[],
	);

	const seekStartSec =
		flow.longestPauseAtMs !== null ? Math.max(0, Math.floor((flow.longestPauseAtMs - 2000) / 1000)) : 0;

	const togglePauseAudio = () => {
		if (!audioUrl) return;
		if (playingPause && audioRef.current) {
			audioRef.current.pause();
			setPlayingPause(false);
			return;
		}
		const audio = audioRef.current ?? new Audio(audioUrl);
		markAudioInline(audio);
		audioRef.current = audio;
		audio.onended = () => setPlayingPause(false);
		audio.onpause = () => setPlayingPause(false);
		audio.currentTime = seekStartSec;
		setPlayingPause(true);
		void audio.play().catch(() => setPlayingPause(false));
	};

	const total = Math.max(1, flow.totalMs);

	return (
		<div className="px-[18px] pt-4 pb-3.5">
			<div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 text-[12.5px] text-ink-3">
				<span>
					<b className="font-[550] text-ink-2">Voice flow</b> · 0:00 to {clockOf(flow.totalMs / 1000)}
				</span>
				{audioUrl && flow.longestPauseAtMs !== null && flow.longestPauseMs >= 1000 && (
					<button
						type="button"
						onClick={togglePauseAudio}
						className="lanna-press inline-flex items-center gap-1.5 rounded-[7px] bg-well px-2.5 py-1 font-ui text-[12.5px] font-[550] text-ink-2 shadow-[inset_0_0_0_1px_var(--q-line-2)] hover:bg-well-2"
						data-testid="debrief-hear-pause"
					>
						{playingPause ? (
							<SquareIcon className="size-3 fill-current text-teal" />
						) : (
							<PlayIcon className="size-3 fill-current text-teal" />
						)}
						<CapLabel>{playingPause ? "Stop clip" : `Hear pause at ${clockOf(seekStartSec)}`}</CapLabel>
					</button>
				)}
			</div>
			<div
				className="debrief-flow-reveal flex h-[22px] items-center gap-0.5 rounded-md bg-well p-[3px]"
				role="img"
				aria-label="Voice activity timeline"
				data-testid="debrief-flow-bar"
			>
				{flow.segments.map((segment, index) => {
					const duration = segment.endMs - segment.startMs;
					const widthPct = Math.max(0.8, (duration / total) * 100);
					const isStall = segment.kind === "pause" && duration >= 2500;
					return (
						<span
							key={index}
							style={{ width: `${widthPct}%` }}
							className={cn(
								"h-full rounded-[3px]",
								segment.kind === "voice" && "bg-teal",
								segment.kind === "pause" && !isStall && "bg-transparent",
								isStall && "bg-miss-soft shadow-[inset_0_0_0_1px_var(--q-miss)]",
							)}
						/>
					);
				})}
			</div>
		</div>
	);
}

function RepairItem({ repair, lang }: { repair: SpeechRepair; lang?: string }) {
	const [saved, setSaved] = useState(false);
	const [saving, setSaving] = useState(false);

	const enqueue = async () => {
		if (!repair.slug || saved || saving) return;
		setSaving(true);
		try {
			const response = await fetch("/api/review/enqueue", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ slugs: [repair.slug] }),
			});
			if (response.ok) setSaved(true);
		} finally {
			setSaving(false);
		}
	};

	return (
		<li className="flex items-start gap-3.5 py-3.5">
			<button
				type="button"
				onClick={() => void speak(repair.right).catch(() => {})}
				className={PLAY_ROW}
				aria-label={`Play: ${repair.right}`}
				title="Play"
			>
				<Volume2Icon className="size-4" strokeWidth={1.6} />
			</button>
			<div className="min-w-0 flex-1">
				<p className="font-prose text-[16px] leading-snug tracking-[-0.008em] text-foreground" lang={lang}>
					<span className="text-[14.5px] font-normal text-ink-3 line-through decoration-[var(--q-ink-4)]">
						{repair.yours}
					</span>
					<span className="mx-2 text-ink-4" aria-hidden="true">
						→
					</span>
					<strong className="font-semibold text-foreground">{repair.right}</strong>
				</p>
				{repair.rule && (
					<p className="mt-1 font-ui text-[12.5px] text-ink-3" data-no-word-lookup="true">
						{repair.rule}
					</p>
				)}
			</div>
			{repair.slug && (
				<button
					type="button"
					onClick={() => void enqueue()}
					disabled={saved || saving}
					className={cn(SECONDARY, SMALL, "ml-auto shrink-0 self-center")}
					data-testid="debrief-enqueue"
				>
					{saved ? <CheckIcon className="lanna-pop size-3.5 text-teal" /> : <PlusIcon className="size-3.5" />}
					<CapLabel>{saved ? "In Review" : "Review"}</CapLabel>
				</button>
			)}
		</li>
	);
}

export function SpeechDebriefView({
	eyebrow,
	wpm,
	activeSec,
	xp,
	flow,
	audioUrl,
	targets,
	transcript,
	transcribeError,
	debrief,
	delta,
	lang,
	transcriptTestId = "debrief-transcript",
}: SpeechDebriefProps) {
	const heard = transcript.trim().length > 0;
	const hitCount = targets.filter((target) => target.hit).length;
	const missedTargets = targets.filter((target) => !target.hit);
	const talkingPct = flow ? Math.round(flow.talkingShare * 100) : null;
	const voiceSec = flow ? Math.round(flow.voiceMs / 1000) : 0;
	const pauseSec = flow ? Math.round(flow.pauseMs / 1000) : 0;

	return (
		<div>
			<div className="debrief-wave" style={{ "--delay": "0ms", "--rise": "8px" } as CSSProperties}>
				<p className="q-date flex items-center gap-1.5">
					<QIcon name="speak" className="text-teal" />
					<span>{eyebrow}</span>
				</p>
				<div className="mt-1.5 flex flex-wrap items-baseline justify-between gap-3">
					<h1 className="font-ui text-[30px] leading-[1.15] font-semibold tracking-[-0.028em] tabular-nums text-foreground">
						{heard && wpm > 0 ? (
							<>
								{wpm} words a minute{" "}
								<span className="text-[19px] font-[450] tracking-[-0.012em] text-ink-3">
									· {clockOf(activeSec)} of practice
								</span>
							</>
						) : (
							`${clockOf(activeSec)} of practice`
						)}
					</h1>
					{xp > 0 && (
						<span className="lanna-fade rounded-[7px] bg-teal-wash px-2.5 py-1 font-ui text-[13.5px] font-semibold tabular-nums text-teal-2">
							+{xp} XP
						</span>
					)}
				</div>
				<p className="mt-1 text-sm text-ink-2">Pronunciation unscored</p>
			</div>

			{delta && (
				<div
					className="debrief-wave mt-3 flex flex-wrap gap-2"
					style={{ "--delay": "30ms", "--rise": "4px" } as CSSProperties}
					data-testid="debrief-pass-delta"
				>
					{delta.wpmDelta !== 0 && (
						<DeltaPill
							label={`${delta.wpmDelta > 0 ? "+" : ""}${delta.wpmDelta} wpm vs pass 1`}
							positive={delta.wpmDelta > 0}
						/>
					)}
					{delta.talkingShareDelta !== 0 && (
						<DeltaPill
							label={`${delta.talkingShareDelta > 0 ? "+" : ""}${delta.talkingShareDelta}% talking time`}
							positive={delta.talkingShareDelta > 0}
						/>
					)}
					{delta.longestPauseDeltaMs !== 0 && (
						<DeltaPill
							label={`${delta.longestPauseDeltaMs < 0 ? "" : "+"}${(delta.longestPauseDeltaMs / 1000).toFixed(1)} s longest pause`}
							positive={delta.longestPauseDeltaMs < 0}
						/>
					)}
					{delta.targetsDelta !== 0 && (
						<DeltaPill
							label={`${delta.targetsDelta > 0 ? "+" : ""}${delta.targetsDelta} target words`}
							positive={delta.targetsDelta > 0}
						/>
					)}
				</div>
			)}

			<section
				className="q-card debrief-wave mt-5 overflow-hidden"
				style={{ "--delay": "55ms", "--rise": "6px" } as CSSProperties}
				aria-label="Speaking summary"
			>
				{flow && flow.totalMs > 0 && <FlowTimeline flow={flow} audioUrl={audioUrl} />}
				<div
					className={cn(
						"grid grid-cols-1 divide-y divide-[var(--q-line)] sm:grid-cols-3 sm:divide-x sm:divide-y-0",
						flow && flow.totalMs > 0 && "border-t border-[var(--q-line)]",
					)}
				>
					<div className="flex flex-col gap-0.5 px-[18px] py-3.5">
						<span className="font-ui text-xs text-ink-3">{flow ? "Talking time" : "Practice time"}</span>
						<span className="font-ui text-[18px] font-semibold tracking-[-0.015em] tabular-nums text-foreground">
							{talkingPct !== null ? `${talkingPct}%` : clockOf(activeSec)}
						</span>
						<span className="font-ui text-xs tabular-nums text-ink-4">
							{flow ? `${voiceSec} s voice · ${pauseSec} s pauses` : "No mic levels"}
						</span>
					</div>
					<div className="flex flex-col gap-0.5 px-[18px] py-3.5">
						<span className="font-ui text-xs text-ink-3">Longest pause</span>
						<span className="font-ui text-[18px] font-semibold tracking-[-0.015em] tabular-nums text-foreground">
							{flow ? formatPause(flow.longestPauseMs) : "—"}
						</span>
						<span className="font-ui text-xs tabular-nums text-ink-4">
							{flow && flow.longestPauseAtMs !== null ? `at ${clockOf(flow.longestPauseAtMs / 1000)}` : "No long pause"}
						</span>
					</div>
					<div className="flex flex-col gap-0.5 px-[18px] py-3.5">
						<span className="font-ui text-xs text-ink-3">Target words used</span>
						<span className="font-ui text-[18px] font-semibold tracking-[-0.015em] tabular-nums text-teal-2">
							{targets.length === 0 ? "Open topic" : heard ? `${hitCount} of ${targets.length}` : "Not transcribed"}
						</span>
						<span className="truncate font-ui text-xs text-ink-4">
							{targets.length === 0
								? "Free talk"
								: !heard
									? "Add a speech-to-text key"
									: missedTargets.length > 0
										? `missed: ${missedTargets
												.slice(0, 2)
												.map((target) => target.label)
												.join(", ")}`
										: "All targets hit"}
						</span>
					</div>
				</div>
			</section>

			{!heard && (
				<p className="mt-3 font-prose text-sm text-ink-3">
					{transcribeError && !/No speech-to-text key/.test(transcribeError)
						? `Nothing was transcribed (${transcribeError}), so only your time and voice flow count.`
						: "Nothing was transcribed, so only your time and voice flow count. A speech-to-text key in Settings lets the app check target words and repairs."}
				</p>
			)}

			{debrief && debrief.repairs.length > 0 && (
				<section
					className="debrief-wave mt-6"
					style={{ "--delay": "100ms", "--rise": "5px" } as CSSProperties}
					data-testid="debrief-repairs"
				>
					<h2 className="q-sh">
						{debrief.repairs.length === 1 ? "One thing to clean up next pass" : "Things to clean up next pass"}
					</h2>
					<ul className="divide-y divide-[var(--q-line)]">
						{debrief.repairs.map((repair, index) => (
							<RepairItem key={`${repair.yours}-${index}`} repair={repair} lang={lang} />
						))}
					</ul>
				</section>
			)}

			{debrief?.rescue && (
				<section
					className="debrief-wave mt-6"
					style={{ "--delay": "115ms", "--rise": "5px" } as CSSProperties}
					data-testid="debrief-rescue"
				>
					<h2 className="q-sh">
						One way to land &ldquo;{debrief.rescue.word}&rdquo; <small>for pass 2</small>
					</h2>
					<SentenceRows>
						<SentenceRow
							sentence={debrief.rescue.text}
							translation={debrief.rescue.en}
							lang={lang}
							onPlay={() => void speak(debrief.rescue!.text).catch(() => {})}
						/>
					</SentenceRows>
				</section>
			)}

			{heard && (
				<section className="debrief-wave mt-6" style={{ "--delay": "130ms", "--rise": "0px" } as CSSProperties}>
					<h2 className="q-sh">What the app heard {hitCount > 0 && <small>target words shaded</small>}</h2>
					<p className="font-prose text-[16px] leading-[1.7] text-ink-2" lang={lang} data-testid={transcriptTestId}>
						{renderHighlightedTranscript(transcript, targets, lang)}
					</p>
				</section>
			)}
		</div>
	);
}
