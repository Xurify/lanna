"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
	CheckIcon,
	ChevronLeftIcon,
	ChevronRightIcon,
	EyeIcon,
	LanguagesIcon,
	LoaderCircleIcon,
	PauseIcon,
	PlayIcon,
	RepeatIcon,
	SnailIcon,
} from "lucide-react";
import { IconSwap } from "@/components/ui/icon-swap";
import { cn } from "@/lib/utils";
import { BUTTON, PRIMARY, SECONDARY } from "@/components/ui/learn-buttons";
import { onFocusedControl } from "@/components/task-frame";
import { useActiveLanguage } from "@/components/speech";
import { sfx, soundOn, subscribeSound, volume } from "@/components/lesson/sound";
import { Word } from "@/components/reading/word";
import {
	formatClock,
	isDownloadedMediaId,
	isTikTokId,
	openOnLabel,
	type SegmentStat,
	type VideoRecord,
	type WatchMode,
	captionLanguageName,
} from "@/src/core";
import {
	loadYouTubeApi,
	PLAYER_ERROR_AUDIO,
	PLAYER_STATE,
	type PlayerEvents,
	type YTNamespace,
	type YTPlayer,
} from "@/components/watch/youtube-api";
import { videoUrl } from "@/src/core";
import { COLUMN, SLOW_RATE, TopBar } from "./watch-shared";

// ─── The screen: YouTube's player with both subtitles ───────────────────────

function mountAudioPlayer(holder: HTMLElement, id: string, events: PlayerEvents): YTPlayer {
	const src = `/api/watch/audio?id=${encodeURIComponent(id)}`;
	const cover = document.createElement("img");
	cover.src = `${src}&cover=1`;
	cover.alt = "";
	cover.onerror = () => cover.remove();
	const clip = isTikTokId(id);
	const audio = document.createElement(clip ? "video" : "audio");
	audio.src = src;
	audio.preload = "auto";
	audio.controls = true;
	if (clip) {
		(audio as HTMLVideoElement).playsInline = true;
		(audio as HTMLVideoElement).poster = cover.src;
		audio.className = "absolute inset-0 size-full object-contain";
	} else {
		cover.className = "absolute inset-0 size-full object-cover";
		audio.className = "absolute inset-x-0 bottom-0 w-full";
	}
	const syncSound = () => {
		audio.muted = !soundOn();
		audio.volume = volume();
	};
	syncSound();
	const unsubscribeSound = subscribeSound(syncSound);
	if (clip) holder.replaceChildren(audio);
	else holder.replaceChildren(cover, audio);
	audio.addEventListener("loadedmetadata", () => events.onReady());
	audio.addEventListener("play", () => events.onStateChange({ data: PLAYER_STATE.PLAYING }));
	audio.addEventListener("pause", () => events.onStateChange({ data: PLAYER_STATE.PAUSED }));
	audio.addEventListener("ended", () => events.onStateChange({ data: PLAYER_STATE.ENDED }));
	audio.addEventListener("error", () => events.onError({ data: PLAYER_ERROR_AUDIO }));
	return {
		playVideo: () => void audio.play().catch(() => {}),
		pauseVideo: () => audio.pause(),
		seekTo: (seconds: number) => {
			audio.currentTime = seconds;
		},
		getCurrentTime: () => audio.currentTime,
		setPlaybackRate: (rate: number) => {
			audio.playbackRate = rate;
		},
		destroy: () => {
			unsubscribeSound();
			audio.pause();
			audio.removeAttribute("src");
			audio.load();
		},
	};
}

interface LineState {
	replays: number;
	slow: boolean;
	revealedText: boolean;
	revealedMeaning: boolean;
	got?: SegmentStat["got"];
}

const fresh = (): LineState => ({
	replays: 0,
	slow: false,
	revealedText: false,
	revealedMeaning: false,
});

export function Screen({
	video,
	mode,
	tapped,
	onTap,
	onMode,
	onShelf,
	onDone,
	onPlaying,
	onReady,
	onDeciding,
}: {
	video: VideoRecord;
	mode: WatchMode;
	tapped: string[];
	onTap: (key: string) => void;
	onMode: (m: WatchMode) => void;
	onShelf: () => void;
	onDone: (stats: SegmentStat[]) => void;
	onPlaying: (on: boolean) => void;
	onReady: (on: boolean) => void;
	onDeciding: (on: boolean) => void;
}) {
	const lang = useActiveLanguage();
	const holder = useRef<HTMLDivElement>(null);
	const player = useRef<YTPlayer | null>(null);
	const [ready, setReady] = useState(false);
	const [playerError, setPlayerError] = useState<string | null>(null);
	const [idx, setIdx] = useState(0);
	const [playing, setPlaying] = useState(false);
	useEffect(() => {
		onPlaying(playing);
		return () => onPlaying(false);
	}, [playing, onPlaying]);
	const [atEnd, setAtEnd] = useState(false);
	const [heard, setHeard] = useState(false);
	const [rate, setRate] = useState(1);
	const [line, setLine] = useState<LineState>(fresh());
	const [showEn, setShowEn] = useState(true);
	const [popover, setPopover] = useState<number | null>(null);
	const lines = useRef(new Map<number, LineState>());
	const segs = video.segments;
	const seg = segs[idx]!;
	const idxRef = useRef(idx);
	idxRef.current = idx;
	const modeRef = useRef(mode);
	modeRef.current = mode;
	const atEndRef = useRef(false);

	// The player: YouTube's own, in the box that already has its size (no
	// layout shift); the first line starts as soon as it is ready.
	useEffect(() => {
		let alive = true;
		let p: YTPlayer | null = null;
		const api: Promise<YTNamespace | null> = isDownloadedMediaId(video.id) ? Promise.resolve(null) : loadYouTubeApi();
		api
			.then((YT) => {
				if (!alive || !holder.current) return;
				const events: PlayerEvents = {
					onReady: () => {
						if (!alive) return;
						player.current = p;
						// YouTube remembers "captions on" per viewer and ignores
						// cc_load_policy for it; the lines are ours to show.
						try {
							p!.unloadModule?.("captions");
							p!.unloadModule?.("cc");
						} catch {}
						setReady(true);
						p!.seekTo(segs[0]!.start, true);
						p!.playVideo();
					},
					onStateChange: (e) => {
						if (!alive) return;
						setPlaying(e.data === PLAYER_STATE.PLAYING);
						if (e.data === PLAYER_STATE.PLAYING) setHeard(true);
						if (e.data === PLAYER_STATE.ENDED && modeRef.current === "flow") setAtEnd(true);
					},
					onError: (event) => {
						if (!alive) return;
						const code = event.data;
						setPlayerError(
							code === PLAYER_ERROR_AUDIO
								? "The audio could not be played. The lines still work here."
								: code === 101 || code === 150
									? "The owner of this video does not allow it to be embedded. Open it on YouTube and read the lines here."
									: code === 100
										? "This video was removed or is private."
										: code === 2
											? "This video link looks invalid. The lines still work here."
											: code === 5
												? "YouTube's player could not play this video in this browser. Open it on YouTube and read the lines here."
												: "YouTube could not play this video. The lines still work here.",
						);
					},
				};
				if (!YT) {
					p = mountAudioPlayer(holder.current, video.id, events);
					return;
				}
				const el = document.createElement("div");
				holder.current.replaceChildren(el);
				p = new YT.Player(el, {
					videoId: video.id,
					width: "100%",
					height: "100%",
					host: "https://www.youtube-nocookie.com",
					playerVars: {
						controls: 1,
						rel: 0,
						modestbranding: 1,
						playsinline: 1,
						cc_load_policy: 0,
						iv_load_policy: 3,
						disablekb: 1,
						fs: 0,
						origin: window.location.origin,
						start: Math.floor(segs[0]!.start),
						...(video.fragment ? { end: Math.ceil(segs[segs.length - 1]!.end + 1) } : {}),
					},
					events,
				});
			})
			.catch((err: Error) => alive && setPlayerError(err.message));
		return () => {
			alive = false;
			try {
				p?.destroy();
			} catch {
				// already gone
			}
			player.current = null;
		};
	}, [video.id]);

	// The clock: in step mode the video stops at the line's end; in flow
	// mode the line under the video follows the sound.
	useEffect(() => {
		if (!ready) return;
		const tick = setInterval(() => {
			const p = player.current;
			if (!p) return;
			let t = 0;
			try {
				t = p.getCurrentTime();
			} catch {
				return;
			}
			const i = idxRef.current;
			const s = segs[i]!;
			if (modeRef.current === "step") {
				if (t >= s.end - 0.06 && !atEndRef.current) {
					atEndRef.current = true;
					p.pauseVideo();
					setAtEnd(true);
				}
				return;
			}
			// Flow: the line that holds the clock (the last one started).
			let j = i;
			const nextStart = segs[i + 1]?.start ?? Number.POSITIVE_INFINITY;
			if (t < s.start - 0.3 || t >= nextStart) {
				j = segs.findIndex((x, k) => t >= x.start && (k + 1 >= segs.length || t < segs[k + 1]!.start));
				if (j < 0) j = t < segs[0]!.start ? 0 : segs.length - 1;
			}
			if (j !== i) {
				setIdx(j);
				setPopover(null);
			}
		}, 120);
		return () => clearInterval(tick);
	}, [ready, segs]);

	const seek = useCallback(
		(i: number, play = true) => {
			const p = player.current;
			const s = segs[i];
			if (!p || !s) return;
			atEndRef.current = false;
			setAtEnd(false);
			p.seekTo(Math.max(0, s.start - 0.05), true);
			if (play) p.playVideo();
		},
		[segs],
	);

	const goTo = useCallback(
		(i: number, play = true) => {
			const next = Math.max(0, Math.min(segs.length - 1, i));
			setIdx(next);
			setPopover(null);
			setHeard(false);
			setLine(lines.current.get(next) ?? fresh());
			seek(next, play);
		},
		[segs.length, seek],
	);

	const update = useCallback((patch: Partial<LineState>) => {
		const n = { ...(lines.current.get(idxRef.current) ?? fresh()), ...patch };
		lines.current.set(idxRef.current, n);
		setLine(n);
	}, []);

	const replay = useCallback(() => {
		if (modeRef.current === "step")
			update({
				replays: (lines.current.get(idxRef.current)?.replays ?? 0) + 1,
			});
		seek(idxRef.current);
	}, [seek, update]);

	const toggleSlow = useCallback(() => {
		const p = player.current;
		if (!p) return;
		const next = rate === 1 ? SLOW_RATE : 1;
		p.setPlaybackRate(next);
		setRate(next);
		if (next !== 1 && modeRef.current === "step") {
			update({ slow: true });
			seek(idxRef.current);
		}
	}, [rate, seek, update]);

	const showText = useCallback(() => update({ revealedText: true }), [update]);
	// The meaning only after the Slovak is on screen: hear, then read, then
	// translate — never English straight from the audio (docs/research/
	// desirable-difficulties.md).
	const showMeaning = useCallback(() => {
		if (!(lines.current.get(idxRef.current)?.revealedText ?? false)) return;
		update({ revealedMeaning: true });
	}, [update]);

	const togglePlay = useCallback(() => {
		const p = player.current;
		if (!p) return;
		if (playing) p.pauseVideo();
		else if (modeRef.current === "step" && atEndRef.current) seek(idxRef.current);
		else p.playVideo();
	}, [playing, seek]);

	const statsOf = useCallback((): SegmentStat[] => {
		const out: SegmentStat[] = [];
		for (const [i, l] of lines.current) {
			if (!l.got) continue;
			const s = segs[i]!;
			out.push({
				i,
				words: s.tokens.filter((t) => t.word).length,
				sec: Math.round((s.end - s.start) * 100) / 100,
				replays: l.replays,
				slow: l.slow,
				revealed: l.revealedText || l.revealedMeaning,
				got: l.got,
			});
		}
		return out.sort((a, b) => a.i - b.i);
	}, [segs]);

	const advance = useCallback(() => {
		const i = idxRef.current;
		if (i + 1 < segs.length) goTo(i + 1);
		else {
			player.current?.pauseVideo();
			onDone(statsOf());
		}
	}, [segs.length, goTo, onDone, statsOf]);

	/** Got it: on the first unaided listen, or after help. */
	const gotIt = useCallback(() => {
		const l = lines.current.get(idxRef.current) ?? fresh();
		if (l.got === "no") {
			advance();
			return;
		}
		const first = l.replays === 0 && !l.slow && !l.revealedText && !l.revealedMeaning;
		lines.current.set(idxRef.current, { ...l, got: first ? "first" : "after" });
		sfx.right(first ? 2 : 1);
		advance();
	}, [advance]);

	/** Not yet: both lines appear, the line plays once more with them,
	 *  and Continue moves on. Its new words go to the deck. */
	const notYet = useCallback(() => {
		const l = lines.current.get(idxRef.current) ?? fresh();
		if (l.got === "no") return;
		sfx.wrong();
		update({ got: "no", revealedText: true, revealedMeaning: true });
		seek(idxRef.current);
	}, [seek, update]);

	useEffect(() => {
		const onKey = (event: KeyboardEvent) => {
			if (event.defaultPrevented || event.repeat || event.metaKey || event.ctrlKey || event.altKey) return;
			if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) return;
			if (popover !== null) return;
			const key = event.key.toLowerCase();
			if (event.key === " ") {
				if (onFocusedControl(event)) return;
				event.preventDefault();
				togglePlay();
			} else if (key === "r") replay();
			else if (key === "s") toggleSlow();
			else if (key === "t" && mode === "step") showText();
			else if (key === "m") {
				if (mode === "step") showMeaning();
				else setShowEn((shown) => !shown);
			} else if (event.key === "Enter" && mode === "step") {
				if (onFocusedControl(event)) return;
				event.preventDefault();
				if (heard || atEnd || playerError) gotIt();
			} else if (key === "n" && mode === "step") notYet();
			else if (event.key === "ArrowLeft") goTo(idx - 1);
			else if (event.key === "ArrowRight") {
				if (mode === "step" && idx + 1 >= segs.length) onDone(statsOf());
				else goTo(idx + 1);
			}
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, [
		popover,
		mode,
		heard,
		atEnd,
		playerError,
		idx,
		segs.length,
		togglePlay,
		replay,
		toggleSlow,
		showText,
		showMeaning,
		gotIt,
		notYet,
		goTo,
		onDone,
		statsOf,
	]);

	// A click on the player puts keyboard focus inside YouTube's iframe,
	// where our window-level shortcuts (T, R, S, M...) never fire. Take it back.
	useEffect(() => {
		const reclaim = () => {
			setTimeout(() => {
				if (document.activeElement instanceof HTMLIFrameElement) {
					document.activeElement.blur();
					window.focus();
				}
			}, 0);
		};
		window.addEventListener("blur", reclaim);
		return () => window.removeEventListener("blur", reclaim);
	}, []);

	// A word popover pauses the video; close it with a click outside.
	useEffect(() => {
		if (popover === null) return;
		player.current?.pauseVideo();
		const close = (e: MouseEvent) => {
			const t = e.target as HTMLElement | null;
			if (!t?.closest("[data-word-popover]") && !t?.closest("[data-word]")) setPopover(null);
		};
		const onKey = (e: KeyboardEvent) => e.key === "Escape" && setPopover(null);
		window.addEventListener("mousedown", close);
		window.addEventListener("keydown", onKey);
		return () => {
			window.removeEventListener("mousedown", close);
			window.removeEventListener("keydown", onKey);
		};
	}, [popover]);

	const switchMode = (m: WatchMode) => {
		onMode(m);
		if (m === "step") {
			atEndRef.current = false;
			setAtEnd(false);
			setLine(lines.current.get(idx) ?? fresh());
			seek(idx);
		} else player.current?.playVideo();
	};

	const step = mode === "step";
	const textShown = !step || line.revealedText;
	const translated = video.translatedBy !== "none";
	const meaningShown = translated && (step ? line.revealedMeaning : showEn);
	const prev = idx > 0 ? segs[idx - 1] : null;
	const words = useMemo(() => seg.tokens.filter((t) => t.word).length, [seg]);
	const miss = line.got === "no";
	useEffect(() => {
		onReady(ready);
		return () => onReady(false);
	}, [ready, onReady]);
	// A line waits for the learner once it has played and the video is paused.
	const deciding = step && !playing && heard;
	useEffect(() => {
		onDeciding(deciding);
		return () => onDeciding(false);
	}, [deciding, onDeciding]);

	return (
		<>
			<TopBar
				video={video}
				step={step ? `Line ${idx + 1} of ${segs.length}` : `${formatClock(seg.start)} · ${idx + 1} of ${segs.length}`}
				progress={(idx + (atEnd ? 1 : 0)) / segs.length}
				onShelf={onShelf}
				right={
					<div
						className="flex items-center rounded-md bg-accent p-0.5 font-ui text-xs font-[600]"
						role="group"
						aria-label="Mode"
					>
						<button
							type="button"
							onClick={() => switchMode("step")}
							aria-pressed={step}
							className={cn(
								"rounded-sm px-2 py-1 transition-colors",
								step ? "bg-card text-foreground shadow-raise" : "text-muted-foreground hover:text-foreground",
							)}
							data-testid="watch-mode-step"
						>
							Line by line
						</button>
						<button
							type="button"
							onClick={() => switchMode("flow")}
							aria-pressed={!step}
							className={cn(
								"rounded-sm px-2 py-1 transition-colors",
								!step ? "bg-card text-foreground shadow-raise" : "text-muted-foreground hover:text-foreground",
							)}
							data-testid="watch-mode-flow"
						>
							Straight through
						</button>
					</div>
				}
			/>

			<div className="flex flex-1 flex-col overflow-y-auto">
				<div className={cn(COLUMN, "pt-1")}>
					{/* The player keeps its box from the first paint. */}
					<div
						className="relative mx-auto aspect-video w-full overflow-hidden rounded-lg bg-black"
						style={{ maxWidth: "calc(min(44vh, 460px) * 16 / 9)" }}
						data-testid="watch-player"
					>
						<div ref={holder} className="absolute inset-0 [&>iframe]:size-full" />
						{/* In step mode the lines are ours to show, one at a time:
						    this band covers YouTube's own subtitles for the whole
						    mode (a viewer's remembered caption setting survives
						    cc_load_policy, and after a reveal the player would
						    already show the next line). Clicks pass through. */}
						{ready && !playerError && step && !isDownloadedMediaId(video.id) && (
							<div
								className="pointer-events-none absolute inset-x-0 bottom-0 flex h-[26%] items-end justify-center bg-black pb-2"
								aria-hidden
								data-testid="watch-caption-cover"
							>
								<span className="font-ui text-[11px] font-[600] text-sun-ink/40">
									{textShown ? "the line is below" : "subtitles covered · T to reveal"}
								</span>
							</div>
						)}
						{!ready && !playerError && (
							<div className="absolute inset-0 flex items-center justify-center text-sun-ink/70">
								<LoaderCircleIcon className="size-8 animate-spin" />
							</div>
						)}
					</div>
					{/* The player's own message stays readable; ours sits under it. */}
					{playerError && (
						<div
							className="mx-auto mt-3 flex w-full flex-wrap items-center justify-between gap-3 rounded-xl border border-miss/40 bg-miss-soft px-4 py-3"
							style={{ maxWidth: "calc(min(44vh, 460px) * 16 / 9)" }}
							data-testid="watch-player-error"
						>
							<p className="font-prose text-sm text-foreground">{playerError}</p>
							<div className="flex flex-wrap items-center gap-2">
								{step && (
									<button
										type="button"
										onClick={() => switchMode("flow")}
										className={cn(SECONDARY, "h-9 px-3 text-sm")}
									>
										Switch to Straight through
									</button>
								)}
								<a
									href={videoUrl(video.id, video.channel)}
									target="_blank"
									rel="noreferrer"
									className={cn(SECONDARY, "h-9 px-3 text-sm")}
								>
									{openOnLabel(video.id)}
								</a>
							</div>
						</div>
					)}

					{/* Both subtitles */}
					<div
						className={cn("mt-4", translated && "min-h-[7.5rem]")}
						data-word-column
						data-word-lookup-enabled="true"
						data-testid="watch-subtitles"
					>
						{step && prev && (
							<p
								className="mb-1 truncate font-prose text-sm text-muted-foreground"
								lang={lang?.code}
								aria-hidden="true"
							>
								{prev.sk}
							</p>
						)}
						<div
							className={cn(
								"rounded-lg border px-5 py-4 transition-colors",
								miss ? "border-miss bg-miss-soft" : atEnd && step ? "border-teal-line bg-card" : "bg-card",
							)}
						>
							{textShown ? (
								<p
									className="font-prose text-[1.5rem] leading-[1.5] text-foreground"
									lang={lang?.code}
									data-testid="watch-sk"
								>
									{seg.tokens.map((t, j) =>
										t.word ? (
											<Word
												key={j}
												token={t}
												looked={tapped.includes(t.slug ?? t.text.toLocaleLowerCase(lang?.tag ?? "sk-SK"))}
												open={popover === j}
												onOpen={() => {
													setPopover(j);
													onTap(t.slug ?? t.text.toLocaleLowerCase(lang?.tag ?? "sk-SK"));
													sfx.tap();
												}}
												onClose={() => setPopover(null)}
											/>
										) : (
											<span key={j}>{t.text}</span>
										),
									)}
								</p>
							) : (
								<p
									className="flex items-center gap-3 font-prose text-[1.5rem] leading-[1.5] text-muted-foreground"
									data-testid="watch-hidden"
								>
									<span className="flex gap-1" aria-hidden="true">
										{Array.from({ length: Math.min(words, 14) }).map((_, k) => (
											<span
												key={k}
												className={cn(
													"h-3 rounded-full bg-foreground/15",
													k % 3 === 0 ? "w-8" : k % 3 === 1 ? "w-5" : "w-6",
												)}
											/>
										))}
									</span>
									<span className="font-ui text-sm font-[600]">
										{playing
											? "Listen…"
											: atEnd
												? "Did you get it?"
												: heard
													? "Paused"
													: playerError
														? "Player unavailable"
														: "Starting…"}
									</span>
								</p>
							)}
							{translated && (
								<p
									className={cn(
										"mt-1 font-prose text-base",
										meaningShown ? "text-muted-foreground" : "select-none text-transparent",
									)}
									lang={video.translatedInto ?? "en"}
									data-testid="watch-en"
									aria-hidden={!meaningShown}
								>
									{meaningShown ? seg.en : "·"}
								</p>
							)}
						</div>
					</div>

					{/* Straight through: the transcript, the live line marked */}
					{!step && (
						<ol className="mt-4 flex flex-col pb-6" data-testid="watch-transcript">
							{segs.map((s) => (
								<li key={s.i}>
									<button
										type="button"
										onClick={() => goTo(s.i)}
										className={cn(
											"flex w-full items-baseline gap-3 rounded-xl px-3 py-1.5 text-left transition-colors hover:bg-accent",
											s.i === idx && "bg-teal-wash",
										)}
										ref={(el) => {
											if (s.i === idx && el) el.scrollIntoView({ block: "nearest" });
										}}
									>
										<span className="w-12 shrink-0 font-ui text-xs font-[600] tabular-nums text-muted-foreground">
											{formatClock(s.start)}
										</span>
										<span className="min-w-0 flex-1">
											<span
												className={cn(
													"block font-prose text-base",
													s.i === idx ? "text-foreground" : "text-foreground/80",
												)}
												lang={lang?.code}
											>
												{s.sk}
											</span>
											{meaningShown && s.en && (
												<span
													className="block font-prose text-sm text-muted-foreground"
													lang={video.translatedInto ?? "en"}
												>
													{s.en}
												</span>
											)}
										</span>
									</button>
								</li>
							))}
						</ol>
					)}
				</div>
			</div>

			{/* The controls */}
			<div className={cn("border-t border-border", miss && "bg-miss-soft")}>
				<div className={cn("mx-auto w-full max-w-5xl px-6", "flex min-h-24 flex-wrap items-center gap-2 py-4")}>
					<Ctl
						onClick={togglePlay}
						label={playing ? "Pause" : "Play"}
						keyName="Space"
						icon={
							<IconSwap
								activeKey={playing ? "pause" : "play"}
								icons={[
									{ key: "play", icon: <PlayIcon className="size-4 translate-x-[0.5px] fill-current" /> },
									{ key: "pause", icon: <PauseIcon className="size-4 fill-current" /> },
								]}
							/>
						}
						testId="watch-play"
					/>
					<Ctl
						onClick={replay}
						label="Replay"
						keyName="R"
						icon={<RepeatIcon className="size-4" />}
						testId="watch-replay"
					/>
					<Ctl
						onClick={toggleSlow}
						label={rate === 1 ? "Slower" : "Normal speed"}
						keyName="S"
						active={rate !== 1}
						icon={<SnailIcon className="size-4" />}
						testId="watch-slow"
					/>
					{step ? (
						<>
							<Ctl
								onClick={showText}
								label={captionLanguageName(video.source?.trackLang ?? video.lang)}
								keyName="T"
								active={line.revealedText}
								disabled={line.revealedText}
								icon={<EyeIcon className="size-4" />}
								testId="watch-text"
							/>
							<Ctl
								onClick={showMeaning}
								label="Meaning"
								keyName="M"
								active={line.revealedMeaning}
								disabled={!translated || line.revealedMeaning || !line.revealedText}
								icon={<LanguagesIcon className="size-4" />}
								testId="watch-meaning"
							/>
						</>
					) : (
						<Ctl
							onClick={() => setShowEn((v) => !v)}
							label={meaningShown ? "Hide meaning" : "Meaning"}
							keyName="M"
							active={meaningShown}
							disabled={!translated}
							icon={<LanguagesIcon className="size-4" />}
							testId="watch-meaning"
						/>
					)}
					<div className="ml-auto flex items-center gap-2">
						<button
							type="button"
							onClick={() => goTo(idx - 1)}
							disabled={idx === 0}
							aria-label="Previous line"
							className="flex size-12 items-center justify-center rounded-xl text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:opacity-30"
							data-testid="watch-prev"
						>
							<ChevronLeftIcon className="size-5" />
						</button>
						{step ? (
							miss ? (
								<button
									type="button"
									onClick={advance}
									className={cn(BUTTON, "bg-miss text-background hover:brightness-110")}
									data-testid="watch-continue"
								>
									{idx + 1 >= segs.length ? "Finish" : "Continue"}
								</button>
							) : (
								<>
									<button type="button" onClick={notYet} className={SECONDARY} data-testid="watch-notyet" title="N">
										Not yet
									</button>
									<button
										type="button"
										onClick={gotIt}
										disabled={!heard && !atEnd && !playerError}
										className={PRIMARY}
										data-testid="watch-gotit"
										title="Enter · your own call, nothing checks it"
									>
										<CheckIcon className="size-5" strokeWidth={3} />
										{idx + 1 >= segs.length ? "Got it (my call) · finish" : "Got it (my call)"}
									</button>
								</>
							)
						) : (
							<button type="button" onClick={() => onDone(statsOf())} className={PRIMARY} data-testid="watch-finish">
								{video.questions.length
									? `Answer ${video.questions.length} ${video.questions.length === 1 ? "question" : "questions"}`
									: "Done"}
							</button>
						)}
						<button
							type="button"
							disabled={!step && idx + 1 >= segs.length}
							onClick={() => (step && idx + 1 >= segs.length ? onDone(statsOf()) : goTo(idx + 1))}
							aria-label="Next line"
							className="flex size-12 items-center justify-center rounded-xl text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:opacity-30"
							data-testid="watch-next"
						>
							<ChevronRightIcon className="size-5" />
						</button>
					</div>
				</div>
			</div>
		</>
	);
}

function Ctl({
	onClick,
	label,
	keyName,
	icon,
	active,
	disabled,
	testId,
}: {
	onClick: () => void;
	label: string;
	keyName: string;
	icon: React.ReactNode;
	active?: boolean;
	disabled?: boolean;
	testId: string;
}) {
	return (
		<button
			type="button"
			onClick={onClick}
			disabled={disabled}
			aria-pressed={active}
			title={`${label} (${keyName})`}
			className={cn(
				"inline-flex h-10 items-center gap-1.5 rounded-xl border px-3 font-ui text-sm font-[600] transition-colors hover:bg-foreground/5 disabled:cursor-default disabled:opacity-50",
				active ? "border-foreground/60 text-foreground" : "border-foreground/15 text-foreground/80",
			)}
			data-testid={testId}
		>
			{icon}
			<span className="cap-center hidden sm:inline">{label}</span>
			<kbd className="hidden rounded border bg-card px-1 font-ui text-xs font-[600] text-muted-foreground lg:inline">
				{keyName}
			</kbd>
		</button>
	);
}
