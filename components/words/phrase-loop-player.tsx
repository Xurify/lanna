"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { PauseIcon, PlayIcon, SkipBackIcon, SkipForwardIcon, XIcon } from "lucide-react";
import { soundOn } from "@/components/lesson/sound";
import { prefetchSpeechQueue, speak, stopSpeaking, unlockSpeechAudio } from "@/components/speech";
import { registerSpeechStopper } from "@/components/speech-control";
import { cn } from "@/lib/utils";
import { BETWEEN_PASSES_MS, loopPasses, nextLoopIndex, repeatRoomMs, type LoopPace } from "@/src/core";
import type { PhraseQueue } from "./phrase-loop-context";

type Stage = "slow" | "normal" | "repeat" | null;

const PACE_KEY = "lanna-loop-pace";
const STAGE_LABEL: Record<Exclude<Stage, null>, string> = {
	slow: "Slow",
	normal: "Normal speed",
	repeat: "Your turn",
};

function readPace(): LoopPace {
	try {
		return localStorage.getItem(PACE_KEY) === "normal" ? "normal" : "slow-then-normal";
	} catch {
		return "slow-then-normal";
	}
}

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

const CONTROL =
	"lanna-press grid size-9 shrink-0 place-items-center rounded-full text-ink-2 hover:bg-well hover:text-foreground pointer-coarse:size-11";

export function PhraseLoopPlayer({
	items,
	sheetId,
	sheetTitle,
	tag,
	code,
	index,
	setIndex,
	onPlayingChange,
	onClose,
}: PhraseQueue & {
	index: number;
	setIndex: (index: number) => void;
	onPlayingChange?: (playing: boolean) => void;
	onClose: () => void;
}) {
	const [playing, setPlaying] = useState(false);
	const [stage, setStage] = useState<Stage>(null);
	const [pace, setPaceState] = useState<LoopPace>(readPace);
	const [notice, setNotice] = useState<string | null>(null);

	const paceRef = useRef(pace);
	paceRef.current = pace;
	const runToken = useRef(0);
	const playingRef = useRef(false);
	const startingOwnSpeech = useRef(false);
	const indexRef = useRef(0);

	const halt = useCallback(() => {
		runToken.current++;
		playingRef.current = false;
		setPlaying(false);
		setStage(null);
	}, []);

	const run = useCallback(
		async (token: number, from: number) => {
			let position = from;
			while (token === runToken.current) {
				const item = items[position]!;
				indexRef.current = position;
				setIndex(position);
				if (code) {
					prefetchSpeechQueue(
						[1, 2, 3].map((ahead) => items[(position + ahead) % items.length]?.row.text),
						code,
					);
				}
				const passes = loopPasses(paceRef.current);
				for (let passIndex = 0; passIndex < passes.length; passIndex++) {
					if (!soundOn()) {
						setNotice("Sound is off. Turn it on to play the phrases.");
						halt();
						return;
					}
					const pass = passes[passIndex]!;
					setStage(pass.slow ? "slow" : "normal");
					const startedAt = performance.now();
					startingOwnSpeech.current = true;
					const spoken = speak(item.row.text, undefined, { slow: pass.slow });
					startingOwnSpeech.current = false;
					await spoken.catch(() => {});
					if (token !== runToken.current) return;
					const last = passIndex === passes.length - 1;
					if (last) setStage("repeat");
					await wait(last ? repeatRoomMs(performance.now() - startedAt) : BETWEEN_PASSES_MS);
					if (token !== runToken.current) return;
				}
				position = nextLoopIndex(position, items.length, 1);
			}
		},
		[code, halt, items, setIndex],
	);

	const start = useCallback(
		(from: number) => {
			unlockSpeechAudio();
			setNotice(null);
			const token = ++runToken.current;
			playingRef.current = true;
			setPlaying(true);
			void run(token, from);
		},
		[run],
	);

	const pause = useCallback(() => {
		halt();
		stopSpeaking();
	}, [halt]);

	const skip = useCallback(
		(step: 1 | -1) => {
			const target = nextLoopIndex(indexRef.current, items.length, step);
			if (playingRef.current) {
				stopSpeaking();
				start(target);
			} else {
				indexRef.current = target;
				setIndex(target);
			}
		},
		[items.length, setIndex, start],
	);

	useEffect(() => {
		start(0);
		return () => {
			runToken.current++;
			if (playingRef.current) stopSpeaking();
			playingRef.current = false;
		};
	}, [start]);

	useEffect(
		() =>
			registerSpeechStopper(
				() => {
					if (startingOwnSpeech.current || !playingRef.current) return;
					halt();
				},
				() => playingRef.current,
			),
		[halt],
	);

	useEffect(() => {
		onPlayingChange?.(playing);
	}, [onPlayingChange, playing]);

	useEffect(
		() => () => {
			onPlayingChange?.(false);
		},
		[onPlayingChange],
	);

	const current = items[index];

	useEffect(() => {
		if (typeof navigator === "undefined" || !("mediaSession" in navigator) || !current) return;
		const session = navigator.mediaSession;
		if (typeof MediaMetadata !== "undefined") {
			session.metadata = new MediaMetadata({
				title: current.row.text,
				artist: current.row.meaning ?? "",
				album: sheetTitle,
			});
		}
		session.playbackState = playing ? "playing" : "paused";
	}, [current, playing, sheetTitle]);

	useEffect(() => {
		if (typeof navigator === "undefined" || !("mediaSession" in navigator)) return;
		const session = navigator.mediaSession;
		const handlers: Array<[MediaSessionAction, MediaSessionActionHandler]> = [
			["play", () => start(indexRef.current)],
			["pause", pause],
			["nexttrack", () => skip(1)],
			["previoustrack", () => skip(-1)],
		];
		for (const [action, handler] of handlers) {
			try {
				session.setActionHandler(action, handler);
			} catch {
				// Browsers throw for an action they do not support.
			}
		}
		return () => {
			for (const [action] of handlers) {
				try {
					session.setActionHandler(action, null);
				} catch {}
			}
			session.metadata = null;
			session.playbackState = "none";
		};
	}, [start, pause, skip]);

	const setPace = (next: LoopPace) => {
		setPaceState(next);
		try {
			localStorage.setItem(PACE_KEY, next);
		} catch {
			// Browsers with storage blocked keep the choice for this page only.
		}
	};

	if (!current) return null;

	return (
		<div
			className="@container shrink-0 border-t border-line-2 bg-card pb-[env(safe-area-inset-bottom)]"
			role="region"
			aria-label="Phrases on repeat"
			data-testid="phrase-loop"
		>
			<div className="mx-auto grid max-w-4xl grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-2 gap-y-2 px-3 py-2.5 @lg:px-5 @2xl:grid-cols-[auto_minmax(0,1fr)_auto_auto] @2xl:gap-x-4 @2xl:px-6 @2xl:py-3">
				<div className="row-start-2 flex items-center @2xl:row-start-1 @2xl:gap-1">
					<button type="button" className={CONTROL} onClick={() => skip(-1)} aria-label="Previous phrase">
						<SkipBackIcon className="size-4" />
					</button>
					<button
						type="button"
						className="lanna-press grid size-10 shrink-0 place-items-center rounded-full bg-teal text-primary-foreground hover:bg-teal-2 q-hit"
						onClick={() => (playing ? pause() : start(index))}
						aria-label={playing ? "Pause" : "Play"}
						data-testid="phrase-loop-toggle"
					>
						{playing ? <PauseIcon className="size-4 fill-current" /> : <PlayIcon className="size-4 fill-current" />}
					</button>
					<button type="button" className={CONTROL} onClick={() => skip(1)} aria-label="Next phrase">
						<SkipForwardIcon className="size-4" />
					</button>
				</div>
				<Link
					href={`/words?tab=cheatsheets&sheet=${encodeURIComponent(sheetId)}`}
					className="group col-span-2 row-start-1 min-w-0 rounded-md @2xl:col-span-1 @2xl:col-start-2"
					title={`Open ${sheetTitle}`}
					data-testid="phrase-loop-sheet"
				>
					<p
						lang={tag}
						className="truncate font-prose text-[16px] font-semibold leading-snug text-foreground group-hover:underline"
						data-testid="phrase-loop-text"
					>
						{current.row.text}
					</p>
					<p className="mt-0.5 flex items-baseline gap-1.5 font-ui text-[13px] text-ink-2">
						<span className="shrink-0 tabular-nums">
							{index + 1} of {items.length}
						</span>
						{current.row.meaning && (
							<span className="truncate" lang="en">
								· {current.row.meaning}
							</span>
						)}
						<span className="ml-auto shrink-0 pl-1 font-medium text-teal-2" data-testid="phrase-loop-stage">
							{stage ? STAGE_LABEL[stage] : "Paused"}
						</span>
					</p>
				</Link>
				<div
					className="q-segc col-span-2 row-start-2 justify-self-end @2xl:col-span-1 @2xl:row-start-1 [&>button]:px-2 @lg:[&>button]:px-3"
					role="radiogroup"
					aria-label="Pace"
				>
					<button
						type="button"
						role="radio"
						aria-checked={pace === "slow-then-normal"}
						aria-label="Slow, then normal"
						className={cn(pace === "slow-then-normal" && "on")}
						onClick={() => setPace("slow-then-normal")}
					>
						<span className="@[360px]:hidden">Both</span>
						<span className="hidden @[360px]:inline @lg:hidden">Slow + normal</span>
						<span className="hidden @lg:inline">Slow, then normal</span>
					</button>
					<button
						type="button"
						role="radio"
						aria-checked={pace === "normal"}
						aria-label="Normal only"
						className={cn(pace === "normal" && "on")}
						onClick={() => setPace("normal")}
						data-testid="phrase-loop-normal"
					>
						<span>
							Normal<span className="hidden @lg:inline"> only</span>
						</span>
					</button>
				</div>
				<button
					type="button"
					className={cn(CONTROL, "col-start-3 row-start-1 @2xl:col-start-4")}
					onClick={onClose}
					aria-label="Stop and close the player"
				>
					<XIcon className="size-4" />
				</button>
				{notice && (
					<span role="status" className="col-span-full font-ui text-[13px] text-ink-2">
						{notice}
					</span>
				)}
			</div>
		</div>
	);
}
