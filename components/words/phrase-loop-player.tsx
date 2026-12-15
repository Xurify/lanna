"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { PauseIcon, PlayIcon, SkipBackIcon, SkipForwardIcon, XIcon } from "lucide-react";
import { soundOn } from "@/components/lesson/sound";
import { prefetchSpeechQueue, speak, stopSpeaking, unlockSpeechAudio } from "@/components/speech";
import { registerSpeechStopper } from "@/components/speech-control";
import { cn } from "@/lib/utils";
import { BETWEEN_PASSES_MS, loopPasses, nextLoopIndex, repeatRoomMs, type LoopItem, type LoopPace } from "@/src/core";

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
	sheetTitle,
	tag,
	code,
	onCurrent,
	onClose,
}: {
	items: LoopItem[];
	sheetTitle: string;
	tag?: string;
	code?: string;
	onCurrent: (key: string | null) => void;
	onClose: () => void;
}) {
	const [index, setIndex] = useState(0);
	const [playing, setPlaying] = useState(false);
	const [stage, setStage] = useState<Stage>(null);
	const [pace, setPaceState] = useState<LoopPace>(readPace);
	const [notice, setNotice] = useState<string | null>(null);

	const itemsRef = useRef(items);
	itemsRef.current = items;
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
				const list = itemsRef.current;
				if (list.length === 0) break;
				position = position % list.length;
				const item = list[position]!;
				indexRef.current = position;
				setIndex(position);
				if (code) {
					prefetchSpeechQueue(
						[1, 2, 3].map((ahead) => list[(position + ahead) % list.length]?.row.text),
						code,
					);
				}
				const passes = loopPasses(paceRef.current);
				for (let passIndex = 0; passIndex < passes.length; passIndex++) {
					if (!soundOn()) {
						setNotice("Sound is off. Turn it on to play the phrases.");
						runToken.current++;
						playingRef.current = false;
						setPlaying(false);
						setStage(null);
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
				position = nextLoopIndex(position, itemsRef.current.length, 1);
			}
		},
		[code],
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
			const target = nextLoopIndex(indexRef.current, itemsRef.current.length, step);
			if (playingRef.current) {
				stopSpeaking();
				start(target);
			} else {
				indexRef.current = target;
				setIndex(target);
			}
		},
		[start],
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
			registerSpeechStopper(() => {
				if (startingOwnSpeech.current || !playingRef.current) return;
				halt();
			}),
		[halt],
	);

	const current = items[index % Math.max(1, items.length)];
	const currentKey = current ? `${current.sectionId}:${current.rowIndex}` : null;
	useEffect(() => {
		onCurrent(currentKey);
	}, [currentKey, onCurrent]);
	useEffect(() => () => onCurrent(null), [onCurrent]);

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
			className="sticky bottom-3 z-20 mt-8 rounded-xl border border-line-2 bg-card px-3 py-3 sm:px-4"
			role="region"
			aria-label="Phrases on repeat"
			data-testid="phrase-loop"
		>
			<div className="flex items-center gap-1 sm:gap-2">
				<button type="button" className={CONTROL} onClick={() => skip(-1)} aria-label="Previous phrase">
					<SkipBackIcon className="size-4" />
				</button>
				<button
					type="button"
					className="lanna-press grid size-10 shrink-0 place-items-center rounded-full bg-teal text-primary-foreground hover:bg-teal-2 pointer-coarse:size-11"
					onClick={() => (playing ? pause() : start(index))}
					aria-label={playing ? "Pause" : "Play"}
					data-testid="phrase-loop-toggle"
				>
					{playing ? <PauseIcon className="size-4 fill-current" /> : <PlayIcon className="size-4 fill-current" />}
				</button>
				<button type="button" className={CONTROL} onClick={() => skip(1)} aria-label="Next phrase">
					<SkipForwardIcon className="size-4" />
				</button>
				<div className="ml-1 min-w-0 flex-1 sm:ml-2">
					<p
						lang={tag}
						className="overflow-x-clip text-ellipsis whitespace-nowrap font-prose text-[16px] font-semibold leading-snug text-foreground"
						data-testid="phrase-loop-text"
					>
						{current.row.text}
					</p>
					<p className="overflow-x-clip text-ellipsis whitespace-nowrap font-ui text-[12.5px] text-ink-3">
						<span className="tabular-nums">
							{index + 1} of {items.length}
						</span>
						{current.row.meaning && <span lang="en"> · {current.row.meaning}</span>}
					</p>
				</div>
				<span
					className={cn(
						"hidden w-24 shrink-0 text-right font-ui text-[12.5px] font-[550] sm:block",
						stage === "repeat" ? "text-teal-2" : "text-ink-3",
					)}
					data-testid="phrase-loop-stage"
				>
					{stage ? STAGE_LABEL[stage] : "Paused"}
				</span>
				<button type="button" className={CONTROL} onClick={onClose} aria-label="Stop and close the player">
					<XIcon className="size-4" />
				</button>
			</div>
			<div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1.5">
				<div className="q-segc pointer-coarse:[&>button]:h-10" role="radiogroup" aria-label="Pace">
					<button
						type="button"
						role="radio"
						aria-checked={pace === "slow-then-normal"}
						className={cn(pace === "slow-then-normal" && "on")}
						onClick={() => setPace("slow-then-normal")}
					>
						Slow, then normal
					</button>
					<button
						type="button"
						role="radio"
						aria-checked={pace === "normal"}
						className={cn(pace === "normal" && "on")}
						onClick={() => setPace("normal")}
						data-testid="phrase-loop-normal"
					>
						Normal only
					</button>
				</div>
				<span className="font-ui text-[12.5px] text-ink-3 sm:hidden">{stage ? STAGE_LABEL[stage] : "Paused"}</span>
				{notice && (
					<span role="status" className="font-ui text-[12.5px] text-ink-2">
						{notice}
					</span>
				)}
			</div>
		</div>
	);
}
