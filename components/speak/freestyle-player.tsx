"use client";

import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import {
	ArrowRightIcon,
	CheckIcon,
	FastForwardIcon,
	LoaderCircleIcon,
	MicIcon,
	RepeatIcon,
	ShuffleIcon,
	SquareIcon,
	Volume2Icon,
	VolumeXIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import {
	analyzeSpeechFlow,
	barDurationMs,
	computePassDelta,
	FREESTYLE_STAGES,
	stageConfig,
	type FlowSample,
	type FlowSummary,
	type FreestylePlan,
	type FreestyleStageId,
	type PassDelta,
	type PassSnapshot,
	type SpeechDebrief,
} from "@/src/core";
import {
	COLUMN,
	Centered,
	Dock,
	EnterHint,
	PracticeCard,
	PRIMARY,
	SECONDARY,
	TaskEnd,
	TaskFrame,
	TaskTop,
	endEnterBlocked,
	onFocusedControl,
} from "@/components/task-frame";
import { KBD, QUIET } from "@/components/ui/learn-buttons";
import { CapLabel } from "@/components/ui/cap-label";
import { SpeakHeader } from "@/components/speak/speak-header";
import { BeatPulse, type BeatAudioMode } from "@/components/speak/beat-pulse";
import { Recorder, micSupported, transcribeClip } from "@/components/speak/recorder";
import { SpeechDebriefView, type TargetWordChip } from "@/components/speak/speech-debrief";
import { SourcesNote } from "@/components/sources/sources-note";
import { speak, stopPageSpeech, stopSpeaking, useActiveLanguage } from "@/components/speech";

type Phase = "setup" | "running" | "saving" | "debrief";

interface FreestyleOutcome {
	pass: 1 | 2;
	xp: number;
	wpm: number;
	activeSec: number;
	flow: FlowSummary;
	audioUrl: string | null;
	hitSlugs: string[];
	missedSlugs: string[];
	transcript: string;
	transcribeError?: string;
	debrief: SpeechDebrief | null;
	recommendedStage: FreestyleStageId;
	delta: PassDelta | null;
}

const SAMPLE_INTERVAL_MS = 100;
const VOICE_ACTIVE_LEVEL = 0.22;
const LONGEST_TAKE_MS = 240_000;
const STALL_REVEAL_MS = 2500;
const EASE_OUT_BEZIER = [0.23, 1, 0.32, 1] as const;
const CARD_WAVE_DELAYS = [0, 35, 60, 80] as const;
const AUDIO_MODES: readonly { id: BeatAudioMode; label: string }[] = [
	{ id: "off", label: "Off" },
	{ id: "click", label: "Click" },
	{ id: "groove", label: "Lo-fi beat" },
];
const BALL_RADIUS_PX = 5;

interface BeatPoint {
	x: number;
	y: number;
}

interface BeatAnchors {
	dots: [BeatPoint, BeatPoint, BeatPoint];
	tile: BeatPoint;
}

function nextAudioMode(current: BeatAudioMode): BeatAudioMode {
	if (current === "off") return "groove";
	if (current === "groove") return "click";
	return "off";
}

function measureBeatAnchors(
	row: HTMLLIElement,
	dots: (HTMLSpanElement | null)[],
	tile: HTMLDivElement | null,
): BeatAnchors | null {
	const [dot0, dot1, dot2] = dots;
	if (!dot0 || !dot1 || !dot2 || !tile) return null;
	const rowRect = row.getBoundingClientRect();
	const pointOf = (element: HTMLSpanElement): BeatPoint => {
		const rect = element.getBoundingClientRect();
		return {
			x: rect.left + rect.width / 2 - rowRect.left,
			y: rect.top + rect.height / 2 - rowRect.top,
		};
	};
	const tileRect = tile.getBoundingClientRect();
	return {
		dots: [pointOf(dot0), pointOf(dot1), pointOf(dot2)],
		tile: {
			x: tileRect.left + tileRect.width / 2 - rowRect.left,
			y: tileRect.top - rowRect.top - 1,
		},
	};
}

function clockOf(seconds: number): string {
	const safe = Math.max(0, Math.round(seconds));
	return `${Math.floor(safe / 60)}:${String(safe % 60).padStart(2, "0")}`;
}

function shortGloss(gloss: string): string {
	return gloss.split(";")[0]?.trim() ?? gloss;
}

export function FreestylePlayer({ initial }: { initial: FreestylePlan }) {
	const lang = useActiveLanguage();
	const router = useRouter();
	const reduceMotion = useReducedMotion();
	const [plan, setPlan] = useState<FreestylePlan>(initial);
	const [deckVersion, setDeckVersion] = useState<number>(0);
	const [stage, setStage] = useState<FreestyleStageId>(initial.stage);
	const [rhymePairs, setRhymePairs] = useState<boolean>(initial.rhymePairs);
	const [audioMode, setAudioMode] = useState<BeatAudioMode>("off");
	const [topic, setTopic] = useState<string>("");
	const [loadingPlan, setLoadingPlan] = useState<boolean>(false);

	const [phase, setPhase] = useState<Phase>("setup");
	const [pass, setPass] = useState<1 | 2>(1);
	const [barIndex, setBarIndex] = useState<number>(0);
	const [beatInBar, setBeatInBar] = useState<0 | 1 | 2 | 3>(0);
	const [elapsedMs, setElapsedMs] = useState<number>(0);
	const [liveFlow, setLiveFlow] = useState<FlowSummary | null>(null);
	const [silentMs, setSilentMs] = useState<number>(0);
	const [voiceActive, setVoiceActive] = useState<boolean>(false);
	const [listening, setListening] = useState<boolean>(false);
	const [error, setError] = useState<string | null>(null);

	const [passOneSnapshot, setPassOneSnapshot] = useState<PassSnapshot | null>(null);
	const [outcome, setOutcome] = useState<FreestyleOutcome | null>(null);

	const recorderRef = useRef<Recorder | null>(null);
	const pulseRef = useRef<BeatPulse | null>(null);
	const haloRef = useRef<HTMLSpanElement | null>(null);
	const activeRowRef = useRef<HTMLLIElement | null>(null);
	const ballRef = useRef<HTMLSpanElement | null>(null);
	const dotRefs = useRef<(HTMLSpanElement | null)[]>([null, null, null]);
	const tileRef = useRef<HTMLDivElement | null>(null);
	const anchorsRef = useRef<BeatAnchors | null>(null);
	const samplesRef = useRef<FlowSample[]>([]);
	const startedAtRef = useRef<number>(0);
	const runStartPerfRef = useRef<number>(0);
	const lastVoiceAtRef = useRef<number>(0);
	const levelRef = useRef<number>(0);
	const clockTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
	const beatTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
	const audioUrlRef = useRef<string | null>(null);
	const finishRef = useRef<() => Promise<void>>(async () => {});
	const finishingRef = useRef<boolean>(false);

	const config = stageConfig(stage);
	const effectiveBpm = config.bpm ? (pass === 2 ? Math.round(config.bpm * 1.15) : config.bpm) : null;
	const activeBarMs = barDurationMs(config.bpm, pass);
	const activeBeatMs = activeBarMs ? Math.round(activeBarMs / 4) : 833;
	const totalBars = plan.bars.length;
	const targetSec = activeBarMs
		? Math.round((activeBarMs * Math.max(1, totalBars)) / 1000)
		: Math.max(25, totalBars * 8);

	const revokeAudio = useCallback(() => {
		if (audioUrlRef.current) {
			URL.revokeObjectURL(audioUrlRef.current);
			audioUrlRef.current = null;
		}
	}, []);

	const stopTimers = useCallback(() => {
		if (clockTimerRef.current) {
			clearInterval(clockTimerRef.current);
			clockTimerRef.current = null;
		}
		if (beatTimeoutRef.current) {
			clearTimeout(beatTimeoutRef.current);
			beatTimeoutRef.current = null;
		}
	}, []);

	useEffect(() => {
		pulseRef.current?.setMode(audioMode);
	}, [audioMode]);

	useEffect(() => {
		if (phase !== "running" || activeBarMs === null || reduceMotion) return;
		const beatMs = activeBarMs / 4;
		const updateAnchors = () => {
			if (activeRowRef.current) {
				anchorsRef.current = measureBeatAnchors(activeRowRef.current, dotRefs.current, tileRef.current);
			}
		};
		updateAnchors();
		let observer: ResizeObserver | null = null;
		if (typeof ResizeObserver !== "undefined" && activeRowRef.current) {
			observer = new ResizeObserver(updateAnchors);
			observer.observe(activeRowRef.current);
		}
		let frameId = 0;
		const tick = (nowPerf: number) => {
			const ball = ballRef.current;
			if (!anchorsRef.current) updateAnchors();
			const anchors = anchorsRef.current;
			if (ball && anchors) {
				const elapsedPerf = Math.max(0, nowPerf - runStartPerfRef.current);
				const continuousBeat = elapsedPerf / beatMs;
				const currentBar = Math.floor(continuousBeat / 4);
				const beatStep = Math.floor(continuousBeat) % 4;
				const progress = continuousBeat - Math.floor(continuousBeat);
				const [dot0, dot1, dot2] = anchors.dots;
				const tile = anchors.tile;

				let x = dot0.x;
				let y = dot0.y;
				let opacity = 1;
				let scaleX = 1;
				let scaleY = 1;

				if (beatStep === 0) {
					x = dot0.x + (dot1.x - dot0.x) * progress;
					y = dot0.y + (dot1.y - dot0.y) * progress - 20 * 4 * progress * (1 - progress);
				} else if (beatStep === 1) {
					x = dot1.x + (dot2.x - dot1.x) * progress;
					y = dot1.y + (dot2.y - dot1.y) * progress - 20 * 4 * progress * (1 - progress);
				} else if (beatStep === 2) {
					x = dot2.x + (tile.x - dot2.x) * progress;
					y = dot2.y + (tile.y - dot2.y) * progress - 18 * 4 * progress * (1 - progress);
				} else if (currentBar >= totalBars - 1 || progress < 0.2) {
					x = tile.x;
					y = tile.y;
				} else {
					const returnProgress = (progress - 0.2) / 0.8;
					x = tile.x + (dot0.x - tile.x) * returnProgress;
					y = tile.y + (dot0.y - tile.y) * returnProgress - 8 * 4 * returnProgress * (1 - returnProgress);
					opacity = 1 - 0.55 * Math.sin(Math.PI * returnProgress);
				}

				if (progress < 0.14) {
					const squash = 1 - progress / 0.14;
					scaleX = 1 + 0.2 * squash;
					scaleY = 1 - 0.2 * squash;
				} else if (beatStep < 3 && progress > 0.82) {
					scaleX = 0.92;
					scaleY = 1.08;
				}

				ball.style.transform = `translate3d(${(x - BALL_RADIUS_PX).toFixed(2)}px, ${(y - BALL_RADIUS_PX).toFixed(2)}px, 0) scale(${scaleX.toFixed(3)}, ${scaleY.toFixed(3)})`;
				ball.style.opacity = opacity.toFixed(3);
			}
			frameId = window.requestAnimationFrame(tick);
		};
		tick(performance.now());
		return () => {
			window.cancelAnimationFrame(frameId);
			observer?.disconnect();
		};
	}, [phase, activeBarMs, reduceMotion, barIndex, totalBars]);

	useEffect(
		() => () => {
			stopTimers();
			stopPageSpeech();
			recorderRef.current?.cancel();
			pulseRef.current?.close();
			revokeAudio();
		},
		[stopTimers, revokeAudio],
	);

	const fetchDeck = useCallback(async (nextStage: FreestyleStageId, nextRhyme: boolean, customSeed?: number) => {
		setLoadingPlan(true);
		setError(null);
		try {
			const query = new URLSearchParams({
				stage: nextStage,
				rhyme: nextRhyme ? "1" : "0",
				...(customSeed ? { seed: String(customSeed) } : {}),
			});
			const response = await fetch(`/api/speak/freestyle?${query.toString()}`);
			if (!response.ok) throw new Error(`HTTP ${response.status}`);
			const fresh = (await response.json()) as FreestylePlan;
			setPlan(fresh);
			setDeckVersion((version) => version + 1);
		} catch (fetchError) {
			setError(fetchError instanceof Error ? fetchError.message : String(fetchError));
		} finally {
			setLoadingPlan(false);
		}
	}, []);

	const selectStage = (nextStage: FreestyleStageId) => {
		const nextConfig = stageConfig(nextStage);
		setStage(nextStage);
		setRhymePairs(nextConfig.rhymePairsDefault);
		void fetchDeck(nextStage, nextConfig.rhymePairsDefault);
	};

	const selectAudioMode = (nextMode: BeatAudioMode) => {
		setAudioMode(nextMode);
		const pulse = (pulseRef.current ??= new BeatPulse());
		pulse.setMode(nextMode);
		if (nextMode !== "off" && config.bpm) {
			pulse.preview(nextMode, Math.round(60_000 / config.bpm));
		}
	};

	const toggleRhymePairs = () => {
		const nextValue = !rhymePairs;
		setRhymePairs(nextValue);
		void fetchDeck(stage, nextValue);
	};

	const shuffleDeck = () => {
		void fetchDeck(stage, rhymePairs, Date.now());
	};

	const startRun = useCallback(
		async (runPass: 1 | 2) => {
			if (plan.bars.length === 0) return;
			stopSpeaking();
			stopTimers();
			revokeAudio();
			finishingRef.current = false;
			anchorsRef.current = null;
			setError(null);
			setOutcome(null);
			setPass(runPass);
			setBarIndex(0);
			setBeatInBar(0);
			setElapsedMs(0);
			setSilentMs(0);
			setLiveFlow(null);
			samplesRef.current = [];
			startedAtRef.current = Date.now();
			runStartPerfRef.current = performance.now();
			lastVoiceAtRef.current = startedAtRef.current;
			levelRef.current = 0;
			setPhase("running");

			const pulse = (pulseRef.current ??= new BeatPulse());
			pulse.setMode(audioMode);

			const runBarMs = barDurationMs(config.bpm, runPass);
			if (runBarMs) {
				const beatMs = runBarMs / 4;
				let beatCount = 0;
				pulse.play(0, beatMs);
				const scheduleNextBeat = () => {
					beatCount += 1;
					const targetPerf = runStartPerfRef.current + beatCount * beatMs;
					const delayMs = Math.max(4, targetPerf - performance.now());
					beatTimeoutRef.current = setTimeout(() => {
						const nextBar = Math.floor(beatCount / 4);
						const nextBeat = (beatCount % 4) as 0 | 1 | 2 | 3;
						if (nextBar >= plan.bars.length) {
							void finishRef.current();
							return;
						}
						setBarIndex(nextBar);
						setBeatInBar(nextBeat);
						pulse.play(nextBeat, beatMs);
						scheduleNextBeat();
					}, delayMs);
				};
				scheduleNextBeat();
			}

			clockTimerRef.current = setInterval(() => {
				const now = Date.now();
				const elapsed = now - startedAtRef.current;
				const active = levelRef.current >= VOICE_ACTIVE_LEVEL;
				if (active) lastVoiceAtRef.current = now;
				samplesRef.current.push({ atMs: elapsed, active });
				setElapsedMs(elapsed);
				setSilentMs(now - lastVoiceAtRef.current);
				setVoiceActive(active);
				if (samplesRef.current.length % 4 === 0) {
					setLiveFlow(analyzeSpeechFlow(samplesRef.current, elapsed));
				}
			}, SAMPLE_INTERVAL_MS);

			if (!micSupported()) {
				setError("This browser gives no microphone access. Speak out loud anyway: the runway and clock still run.");
				return;
			}
			const recorder = new Recorder();
			try {
				await recorder.start({
					onLevel: (nextLevel) => {
						levelRef.current = nextLevel;
						if (haloRef.current) {
							haloRef.current.style.transform = `scale(${1 + nextLevel * 0.45})`;
						}
					},
					maxMs: LONGEST_TAKE_MS,
					onAutoStop: () => void finishRef.current(),
				});
				recorderRef.current = recorder;
				setListening(true);
			} catch {
				setError("The microphone was not allowed. Speak out loud anyway: the runway and clock still run.");
			}
		},
		[plan.bars.length, stopTimers, revokeAudio, audioMode, config.bpm],
	);

	const cancelRun = useCallback(() => {
		stopTimers();
		recorderRef.current?.cancel();
		recorderRef.current = null;
		setListening(false);
		setVoiceActive(false);
		setPhase("setup");
	}, [stopTimers]);

	const advanceUntimedBar = useCallback(() => {
		if (phase !== "running" || config.bpm !== null) return;
		if (barIndex + 1 >= plan.bars.length) {
			void finishRef.current();
			return;
		}
		setBarIndex((current) => current + 1);
	}, [phase, config.bpm, barIndex, plan.bars.length]);

	const finishRun = useCallback(async () => {
		if (finishingRef.current) return;
		finishingRef.current = true;
		stopTimers();
		const totalMs = Math.max(1000, Date.now() - startedAtRef.current);
		const flow = analyzeSpeechFlow(samplesRef.current, totalMs);
		const recorder = recorderRef.current;
		recorderRef.current = null;
		setListening(false);
		setVoiceActive(false);
		setPhase("saving");

		let transcript = "";
		let transcribeError: string | undefined;
		let clipUrl: string | null = null;
		if (recorder) {
			try {
				const recording = await recorder.stop();
				if (recording.ms >= 300) {
					clipUrl = URL.createObjectURL(recording.wav);
					audioUrlRef.current = clipUrl;
				}
				transcript = await transcribeClip(recording.wav, lang?.code);
			} catch (transcribeFailure) {
				transcript = "";
				transcribeError = transcribeFailure instanceof Error ? transcribeFailure.message : String(transcribeFailure);
			}
		}

		try {
			const response = await fetch("/api/speak/freestyle", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({
					stage,
					pass,
					bpm: effectiveBpm,
					rhymePairs,
					activeSec: Math.round(totalMs / 1000),
					talkingShare: flow.talkingShare,
					longestPauseMs: flow.longestPauseMs,
					transcript,
					targets: plan.bars,
					tz: new Date().getTimezoneOffset(),
				}),
			});
			const data = (await response.json().catch(() => ({}))) as {
				xp?: number;
				wpm?: number;
				activeSec?: number;
				hitSlugs?: string[];
				missedSlugs?: string[];
				debrief?: SpeechDebrief;
				recommendedStage?: FreestyleStageId;
				message?: string;
			};
			if (!response.ok) throw new Error(data.message ?? `HTTP ${response.status}`);

			const hitSlugs = data.hitSlugs ?? [];
			const missedSlugs = data.missedSlugs ?? [];
			const snapshot: PassSnapshot = {
				wpm: data.wpm ?? 0,
				talkingShare: flow.talkingShare,
				longestPauseMs: flow.longestPauseMs,
				targetsHit: hitSlugs.length,
				targetsTotal: plan.bars.length,
			};

			const delta = pass === 2 && passOneSnapshot ? computePassDelta(passOneSnapshot, snapshot) : null;
			if (pass === 1) setPassOneSnapshot(snapshot);

			setOutcome({
				pass,
				xp: data.xp ?? 0,
				wpm: data.wpm ?? 0,
				activeSec: data.activeSec ?? Math.round(totalMs / 1000),
				flow,
				audioUrl: clipUrl,
				hitSlugs,
				missedSlugs,
				transcript,
				...(transcribeError ? { transcribeError } : {}),
				debrief: data.debrief ?? null,
				recommendedStage: data.recommendedStage ?? stage,
				delta,
			});
			setPhase("debrief");
		} catch (saveError) {
			setError(`Not saved: ${saveError instanceof Error ? saveError.message : String(saveError)}`);
			setPhase("setup");
		}
	}, [stopTimers, lang?.code, stage, pass, effectiveBpm, rhymePairs, plan.bars, passOneSnapshot]);
	finishRef.current = finishRun;

	useEffect(() => {
		const onKey = (event: KeyboardEvent) => {
			if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) return;
			if (event.metaKey || event.ctrlKey || event.altKey) return;
			if (phase === "setup") {
				if (event.key === "Enter" && !onFocusedControl(event)) {
					event.preventDefault();
					void startRun(1);
				} else if (event.key === "Escape") {
					router.push("/speak");
				}
			} else if (phase === "running") {
				if (event.key === " ") {
					event.preventDefault();
					if (config.bpm === null) advanceUntimedBar();
					else void finishRun();
				} else if (event.key === "Enter") {
					event.preventDefault();
					void finishRun();
				} else if (event.key === "Escape") {
					cancelRun();
				}
			} else if (phase === "debrief" && outcome) {
				if (event.key === "Enter" && !endEnterBlocked(event)) {
					event.preventDefault();
					if (outcome.pass === 1) void startRun(2);
					else router.push("/");
				} else if (event.key === "Escape" && !onFocusedControl(event)) {
					router.push("/speak");
				}
			}
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, [phase, config.bpm, outcome, startRun, advanceUntimedBar, finishRun, cancelRun, router]);

	if (phase === "saving") {
		return (
			<TaskFrame>
				<Centered testId="freestyle-saving">
					<p className="flex items-center justify-center gap-3 font-ui text-sm text-muted-foreground">
						<LoaderCircleIcon className="size-5 animate-spin" />
						<CapLabel>Listening back to your bars…</CapLabel>
					</p>
				</Centered>
			</TaskFrame>
		);
	}

	if (phase === "debrief" && outcome) {
		const hitSet = new Set(outcome.hitSlugs);
		const targetChips: TargetWordChip[] = plan.bars.map((bar) => ({
			label: bar.lemma,
			gloss: bar.gloss,
			hit: hitSet.has(bar.slug),
		}));
		const tighterSec = Math.max(15, Math.round(outcome.activeSec * 0.85));
		const nextRecommended = outcome.recommendedStage !== stage ? stageConfig(outcome.recommendedStage) : null;

		return (
			<TaskFrame>
				<TaskEnd
					testId="freestyle-debrief"
					animate={false}
					hint={<EnterHint>{outcome.pass === 1 ? "for tighter second pass" : "for Today"}</EnterHint>}
					actions={
						<>
							<Link href="/" className={QUIET}>
								<CapLabel>Today</CapLabel>
							</Link>
							<button
								type="button"
								onClick={() => {
									setPassOneSnapshot(null);
									setPhase("setup");
									shuffleDeck();
								}}
								className={SECONDARY}
								data-testid="freestyle-new-bars"
							>
								<RepeatIcon className="size-4" />
								<CapLabel>New bars</CapLabel>
							</button>
							{outcome.pass === 1 ? (
								<button
									type="button"
									onClick={() => void startRun(2)}
									className={PRIMARY}
									data-testid="freestyle-pass-two"
								>
									<FastForwardIcon className="size-4" />
									<CapLabel>
										{config.bpm
											? `Say it again at ${Math.round(config.bpm * 1.15)} BPM`
											: `Say it again in ${clockOf(tighterSec)}`}
									</CapLabel>
								</button>
							) : (
								<Link href="/" className={PRIMARY}>
									<CapLabel>Done</CapLabel>
								</Link>
							)}
						</>
					}
				>
					<SpeechDebriefView
						eyebrow={`Speak · Freestyle · ${config.label} · Pass ${outcome.pass}`}
						wpm={outcome.wpm}
						activeSec={outcome.activeSec}
						xp={outcome.xp}
						flow={outcome.flow}
						audioUrl={outcome.audioUrl}
						targets={targetChips}
						transcript={outcome.transcript}
						transcribeError={outcome.transcribeError}
						debrief={outcome.debrief}
						delta={outcome.delta}
						lang={lang?.code}
						transcriptTestId="freestyle-transcript"
					/>
					{nextRecommended && (
						<div
							className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-teal-wash px-4 py-3"
							data-testid="freestyle-level-up"
						>
							<p className="font-prose text-sm text-teal-2">
								Steady flow two runs in a row — ready for{" "}
								<b>
									Stage {nextRecommended.order}: {nextRecommended.label}
								</b>
								?
							</p>
							<button
								type="button"
								onClick={() => {
									setPassOneSnapshot(null);
									setPhase("setup");
									selectStage(nextRecommended.id);
								}}
								className={SECONDARY}
							>
								<CapLabel>Move to {nextRecommended.label}</CapLabel>
								<ArrowRightIcon className="size-4" />
							</button>
						</div>
					)}
				</TaskEnd>
			</TaskFrame>
		);
	}

	if (phase === "running") {
		const visibleEnd = Math.min(plan.bars.length, barIndex + config.lookahead + 1);
		const visibleStart = Math.max(0, barIndex - 1);
		const visibleBars = plan.bars.slice(visibleStart, visibleEnd);
		const showOpeners =
			plan.openers.length > 0 &&
			(config.openersMode === "always" || (config.openersMode === "on-stall" && silentMs >= STALL_REVEAL_MS));
		const progressRatio = config.bpm
			? Math.min(1, (barIndex + (beatInBar + 1) / 4) / Math.max(1, totalBars))
			: Math.min(1, (barIndex + 1) / Math.max(1, totalBars));
		const talkingPct = liveFlow ? Math.round(liveFlow.talkingShare * 100) : 0;

		return (
			<TaskFrame strip={false}>
				<TaskTop
					progress={progressRatio}
					label="Freestyle progress"
					count={
						config.bpm ? `${clockOf(elapsedMs / 1000)} / ${clockOf(targetSec)}` : `Bar ${barIndex + 1} / ${totalBars}`
					}
					onLeave={cancelRun}
				/>
				<div className="flex flex-1 flex-col overflow-y-auto pt-4 pb-8">
					<div className={COLUMN}>
						<PracticeCard
							icon="speak"
							title={`Freestyle · ${config.label}`}
							sub={
								pass === 2
									? `Pass 2 · tighter`
									: rhymePairs
										? `${effectiveBpm ? `${effectiveBpm} BPM` : "Untimed"} · Rhyme pairs on`
										: effectiveBpm
											? `${effectiveBpm} BPM`
											: "Untimed"
							}
							right={<span className="q-pill grey">Editor off</span>}
						>
							{topic.trim() ? (
								<h1 className="font-prose text-[24px] leading-snug font-semibold tracking-[-0.018em] text-foreground">
									{topic.trim()}
								</h1>
							) : (
								<h1 className="font-prose text-[24px] leading-snug font-semibold tracking-[-0.018em] text-foreground">
									Keep talking and land on the target word on beat 4.
								</h1>
							)}
							<p className="mt-1 font-prose text-sm text-ink-3">
								{config.bpm
									? "Fit any short phrase across beats 1–3, then land on the highlighted word (any inflected form counts)."
									: "Say any short phrase ending with the highlighted word, then press Space for the next bar."}
							</p>

							<ol
								className={cn(
									"relative mt-6 flex flex-col overflow-visible",
									config.bpm !== null ? "gap-4 pt-3" : "gap-2.5",
								)}
								aria-label="Target word bars"
								data-testid="freestyle-bars"
							>
								<AnimatePresence mode="popLayout" initial={false}>
									{visibleBars.map((bar, offset) => {
										const actualIndex = visibleStart + offset;
										const isPast = actualIndex < barIndex;
										const isCurrent = actualIndex === barIndex;
										const isBeatFour = isCurrent && config.bpm !== null && beatInBar === 3;
										const showBall = isCurrent && config.bpm !== null && !reduceMotion;
										return (
											<motion.li
												key={`${bar.slug}-${actualIndex}`}
												ref={isCurrent ? activeRowRef : undefined}
												layout={reduceMotion ? false : "position"}
												initial={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 10 }}
												animate={{ opacity: isPast ? 0.55 : isCurrent ? 1 : 0.78, y: 0 }}
												exit={reduceMotion ? { opacity: 0 } : { opacity: 0, y: -10 }}
												transition={{ duration: 0.2, ease: EASE_OUT_BEZIER }}
												className="relative grid grid-cols-[20px_minmax(0,1fr)_minmax(160px,220px)] items-center gap-3 overflow-visible"
												data-testid={isCurrent ? "freestyle-bar-active" : undefined}
											>
												{showBall && (
													<span
														ref={ballRef}
														aria-hidden="true"
														data-testid="freestyle-beat-ball"
														style={{ opacity: 0 }}
														className="pointer-events-none absolute top-0 left-0 z-10 size-2.5 rounded-full bg-teal ring-2 ring-background will-change-transform"
													/>
												)}
												<span
													className={cn(
														"text-right font-ui text-xs font-[550] tabular-nums transition-colors duration-[160ms]",
														isCurrent ? "text-teal-2" : "text-ink-4",
													)}
												>
													{actualIndex + 1}
												</span>

												<div className="grid grid-cols-3 items-center gap-2 px-1" aria-hidden="true">
													{[0, 1, 2].map((beat) => {
														const passedBeat = isPast || (isCurrent && config.bpm !== null && beatInBar > beat);
														const nowBeat = isCurrent && config.bpm !== null && beatInBar === beat;
														return (
															<div key={beat} className="flex items-center gap-2">
																<span
																	key={nowBeat ? `tick-${actualIndex}-${beat}` : `idle-${beat}`}
																	ref={
																		isCurrent
																			? (element) => {
																					dotRefs.current[beat] = element;
																				}
																			: undefined
																	}
																	className={cn(
																		"size-2.5 shrink-0 rounded-full transition-colors duration-[160ms]",
																		nowBeat
																			? "freestyle-beat-tick bg-teal ring-4 ring-[var(--q-teal-wash)]"
																			: passedBeat
																				? "bg-teal"
																				: "bg-well-2",
																	)}
																/>
																<span className="relative h-[2px] flex-1 overflow-hidden rounded-full bg-well-2">
																	{passedBeat && <span className="absolute inset-0 rounded-full bg-teal-line" />}
																	{nowBeat && (
																		<span
																			key={`sweep-${actualIndex}-${beat}`}
																			className="freestyle-beat-sweep absolute inset-0 rounded-full bg-teal"
																			style={{ "--beat-ms": `${activeBeatMs}ms` } as CSSProperties}
																		/>
																	)}
																</span>
															</div>
														);
													})}
												</div>

												<div
													key={isBeatFour ? `land-${actualIndex}` : `tile-${actualIndex}`}
													ref={isCurrent ? tileRef : undefined}
													className={cn(
														"flex h-[50px] items-center justify-between gap-2 rounded-[10px] px-3.5 transition-colors duration-[160ms]",
														isPast && "bg-teal-wash text-teal-2 shadow-[inset_0_0_0_1px_var(--q-teal-line)]",
														isCurrent &&
															(isBeatFour
																? "freestyle-land bg-teal text-[var(--q-on-teal)]"
																: "bg-card text-foreground shadow-[0_0_0_1.5px_var(--q-teal),0_4px_12px_-6px_color-mix(in_srgb,var(--q-shadow)_16%,transparent)]"),
														!isPast && !isCurrent && "bg-well text-ink-2 shadow-[inset_0_0_0_1px_var(--q-line)]",
													)}
												>
													<span
														className="shrink-0 font-prose text-[18px] font-semibold tracking-[-0.015em]"
														lang={lang?.code}
													>
														{bar.lemma}
													</span>
													<span
														className={cn(
															"inline-flex min-w-0 items-center gap-1 font-prose text-xs",
															isBeatFour ? "text-[var(--q-on-teal)]/85" : isPast ? "text-teal-2" : "text-ink-3",
														)}
													>
														<span className="truncate">{shortGloss(bar.gloss)}</span>
														{isPast && <CheckIcon className="size-3.5 shrink-0" />}
													</span>
												</div>
											</motion.li>
										);
									})}
								</AnimatePresence>
							</ol>

							<AnimatePresence initial={false}>
								{showOpeners && (
									<motion.div
										key="freestyle-openers"
										initial={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 6 }}
										animate={{ opacity: 1, y: 0 }}
										exit={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 4 }}
										transition={{ duration: 0.18, ease: EASE_OUT_BEZIER }}
										className="mt-7"
										data-testid="freestyle-openers"
									>
										<h2 className="q-sh">
											Bridge openers <small>grab one to keep moving</small>
										</h2>
										<div className="flex flex-wrap gap-2">
											{plan.openers.map((opener) => (
												<button
													key={opener.text}
													type="button"
													onClick={() => void speak(opener.text.replace(/…/g, "").trim()).catch(() => {})}
													className="lanna-press inline-flex items-baseline gap-1.5 rounded-lg bg-well px-3 py-1.5 text-left transition-colors hover:bg-well-2"
												>
													<span className="font-prose text-[14.5px] font-medium text-foreground" lang={lang?.code}>
														{opener.text}
													</span>
													<span className="font-prose text-xs text-ink-3">{opener.en}</span>
												</button>
											))}
										</div>
									</motion.div>
								)}
							</AnimatePresence>
						</PracticeCard>

						{error && (
							<p className="mt-5 rounded-xl bg-well px-4 py-3 font-prose text-sm text-ink-2" role="status">
								{error}
							</p>
						)}
					</div>
				</div>

				<Dock testId="freestyle-dock">
					<div className={cn(COLUMN, "flex min-h-24 items-center gap-4 py-3.5")}>
						<span className="relative flex size-[76px] shrink-0 items-center justify-center">
							<svg viewBox="0 0 76 76" className="absolute inset-0 -rotate-90" aria-hidden="true">
								<circle cx="38" cy="38" r="35" className="fill-none stroke-well-2" strokeWidth="3" />
								<circle
									cx="38"
									cy="38"
									r="35"
									pathLength={1}
									strokeDasharray="1 1"
									strokeDashoffset={1 - progressRatio}
									strokeLinecap="round"
									className="fill-none stroke-teal transition-[stroke-dashoffset] duration-300 ease-linear"
									strokeWidth="3"
								/>
							</svg>
							<button
								type="button"
								onClick={() => void finishRun()}
								aria-label="Done talking"
								className={cn(
									"lanna-press relative flex size-14 shrink-0 items-center justify-center rounded-full text-on-teal",
									listening ? "bg-miss" : "bg-teal hover:bg-teal-2",
								)}
								data-testid="freestyle-stop"
							>
								{listening && (
									<span
										ref={haloRef}
										className="absolute inset-0 rounded-full bg-miss/30 transition-transform duration-75 ease-out"
										aria-hidden="true"
									/>
								)}
								<SquareIcon className="relative size-5 fill-current" />
							</button>
						</span>

						<div className="min-w-0 flex-1">
							<div className="flex items-center justify-between gap-2 text-xs">
								<span className="inline-flex items-center gap-1.5 font-ui font-[550] text-ink-2">
									<span
										className={cn(
											"size-2 rounded-full transition-colors duration-[160ms]",
											voiceActive ? "bg-teal" : "bg-well-2",
										)}
									/>
									{listening ? `Voice flow · ${talkingPct}% active` : "Talking out loud"}
								</span>
								{liveFlow && liveFlow.longestPauseMs > 0 && (
									<span className="font-ui tabular-nums text-ink-3">
										Longest pause: {(liveFlow.longestPauseMs / 1000).toFixed(1)} s
									</span>
								)}
							</div>

							<div
								className="mt-1.5 flex h-4 items-center gap-0.5 rounded-md bg-well p-0.5 shadow-[inset_0_0_0_1px_var(--q-line)]"
								role="img"
								aria-label="Live voice flow"
							>
								{(liveFlow?.segments ?? []).map((segment, index) => {
									const total = Math.max(1000, liveFlow?.totalMs ?? 1000);
									const widthPct = Math.max(1, ((segment.endMs - segment.startMs) / total) * 100);
									return (
										<span
											key={index}
											style={{ width: `${widthPct}%` }}
											className={cn("h-full rounded-[3px]", segment.kind === "voice" ? "bg-teal" : "bg-transparent")}
										/>
									);
								})}
							</div>

							<p className="mt-1.5 font-prose text-xs text-muted-foreground">
								{config.bpm === null ? (
									<>Space advances to the next bar · Enter finishes early · Escape cancels</>
								) : (
									<>No corrections until you stop · Space when done · Escape cancels</>
								)}
							</p>
						</div>

						<div className="flex shrink-0 flex-col items-end gap-1.5">
							{config.bpm === null ? (
								<button type="button" onClick={advanceUntimedBar} className={PRIMARY} data-testid="freestyle-next-bar">
									<CapLabel>{barIndex + 1 >= totalBars ? "Finish" : "Next bar"}</CapLabel>
									<ArrowRightIcon className="size-4" />
								</button>
							) : (
								<>
									<span className="font-ui text-[22px] leading-none font-semibold tracking-[-0.02em] tabular-nums text-foreground">
										{clockOf(elapsedMs / 1000)}
									</span>
									<button
										type="button"
										onClick={() => setAudioMode((current) => nextAudioMode(current))}
										className={cn(
											"lanna-press inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 font-ui text-xs font-[550]",
											audioMode !== "off"
												? "bg-teal-wash text-teal-2"
												: "bg-well text-ink-3 shadow-[inset_0_0_0_1px_var(--q-line)]",
										)}
										data-testid="freestyle-pulse-toggle"
									>
										{audioMode !== "off" ? <Volume2Icon className="size-3" /> : <VolumeXIcon className="size-3" />}
										<CapLabel>
											{audioMode === "groove"
												? `Lo-fi · ${effectiveBpm} BPM`
												: audioMode === "click"
													? `Click · ${effectiveBpm} BPM`
													: "Audio off"}
										</CapLabel>
									</button>
								</>
							)}
						</div>
					</div>
				</Dock>
			</TaskFrame>
		);
	}

	return (
		<TaskFrame>
			<div className="@container flex flex-1 flex-col overflow-y-auto">
				<div className="mx-auto w-full max-w-4xl px-5 pt-[5vh] pb-14 @md:px-6">
					<SpeakHeader
						title="Freestyle"
						lead="Build short phrases on the runway and land on words you already know. No corrections until you stop."
					/>

					{error && (
						<p className="mt-5 rounded-xl bg-miss-soft px-4 py-2 font-ui text-sm text-miss" role="alert">
							{error}
						</p>
					)}

					<div className="mt-7 flex flex-wrap items-center justify-between gap-4">
						<div className="q-segc" role="tablist" aria-label="Freestyle stage" data-testid="freestyle-stages">
							{FREESTYLE_STAGES.map((entry) => {
								const selected = entry.id === stage;
								return (
									<button
										key={entry.id}
										type="button"
										role="tab"
										aria-selected={selected}
										onClick={() => selectStage(entry.id)}
										className={cn(selected && "on")}
										data-testid={`freestyle-stage-${entry.id}`}
									>
										{entry.order}. {entry.label}
									</button>
								);
							})}
						</div>
						<span className="font-ui text-xs text-ink-3">{config.shortLine}</span>
					</div>

					<section className="q-card mt-6 p-6 sm:p-7" data-testid="freestyle-deck">
						<div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
							<div className="min-w-0">
								<h2 className="font-ui text-[18px] font-semibold tracking-[-0.015em] text-foreground">
									{plan.bars.length} target words {plan.knownCount > 0 ? "from your vocabulary" : "to start with"}
								</h2>
								<p className="mt-0.5 font-prose text-sm text-ink-3">
									Any inflected form counts. Run once with the editor off, review up to 3 slips, then run again tighter.
								</p>
							</div>
							<button
								type="button"
								onClick={shuffleDeck}
								disabled={loadingPlan}
								className={cn(SECONDARY, "shrink-0 self-start")}
								data-testid="freestyle-shuffle"
							>
								<ShuffleIcon className="size-4" />
								<CapLabel>Shuffle words</CapLabel>
							</button>
						</div>

						{plan.bars.length === 0 ? (
							<p className="mt-5 rounded-xl bg-well px-4 py-3 font-prose text-sm text-ink-3">
								No dictionary words loaded for this language yet. Finish a lesson or add words first.
							</p>
						) : (
							<ul
								key={deckVersion}
								className="mt-5 grid grid-cols-2 gap-2 sm:grid-cols-4"
								data-testid="freestyle-preview-words"
							>
								{plan.bars.map((bar, index) => {
									const delay = CARD_WAVE_DELAYS[Math.min(index, CARD_WAVE_DELAYS.length - 1)]!;
									return (
										<li
											key={`${bar.slug}-${index}`}
											className={cn(
												"flex flex-col rounded-[10px] bg-well px-3 py-2.5",
												deckVersion > 0 && "freestyle-card-in",
											)}
											style={
												deckVersion > 0 ? ({ "--delay": `${delay}ms`, "--rise": "5px" } as CSSProperties) : undefined
											}
										>
											<span className="font-ui text-[11.5px] tabular-nums text-ink-4">Bar {index + 1}</span>
											<span className="mt-0.5 font-prose text-[16px] font-semibold text-foreground" lang={lang?.code}>
												{bar.lemma}
											</span>
											<span className="truncate font-prose text-xs text-ink-3">{shortGloss(bar.gloss)}</span>
										</li>
									);
								})}
							</ul>
						)}

						<div className="mt-6 grid grid-cols-1 gap-4 rounded-xl bg-well p-4 sm:grid-cols-2">
							<button
								type="button"
								role="switch"
								aria-checked={rhymePairs}
								onClick={toggleRhymePairs}
								className="lanna-press flex items-center gap-3 text-left"
								data-testid="freestyle-rhyme-toggle"
							>
								<span
									className={cn(
										"relative inline-flex h-5 w-9 shrink-0 rounded-full transition-colors",
										rhymePairs ? "bg-teal" : "bg-[var(--q-box)]",
									)}
									aria-hidden="true"
								>
									<span
										className={cn(
											"freestyle-switch-thumb my-0.5 size-4 rounded-full bg-card",
											rhymePairs ? "translate-x-[18px]" : "translate-x-0.5",
										)}
									/>
								</span>
								<span>
									<span className="block font-ui text-[13.5px] font-[550] text-foreground">Rhyme pairs</span>
									<span className="block font-prose text-xs text-ink-3">
										Pair words with matching endings when your deck has them
									</span>
								</span>
							</button>
							<div className="flex flex-col gap-1.5" data-testid="freestyle-beat-toggle">
								<div className="flex flex-wrap items-center justify-between gap-2">
									<span
										className={cn("font-ui text-[13.5px] font-[550]", config.bpm ? "text-foreground" : "text-ink-2")}
									>
										Beat audio {config.bpm ? `(${config.bpm} BPM)` : "(timed stages only)"}
									</span>
									<div className="q-segc" role="radiogroup" aria-label="Beat audio mode">
										{AUDIO_MODES.map((entry) => {
											const selected = audioMode === entry.id && config.bpm !== null;
											return (
												<button
													key={entry.id}
													type="button"
													role="radio"
													aria-checked={selected}
													disabled={config.bpm === null}
													onClick={() => selectAudioMode(entry.id)}
													className={cn(selected && "on")}
													data-testid={`freestyle-audio-${entry.id}`}
												>
													{entry.label}
												</button>
											);
										})}
									</div>
								</div>
								<span className="block font-prose text-xs text-ink-3">
									{config.bpm
										? "Syncs with the bouncing beat marker — soft click or warm lo-fi groove"
										: "Switch to Steady, Flow, or Improv to turn on the bouncing beat and audio"}
								</span>
							</div>
						</div>

						<div className="mt-5">
							<label htmlFor="freestyle-topic" className="block font-ui text-xs font-[550] text-ink-2">
								Optional theme (leave blank for pure word-to-word improv)
							</label>
							<input
								id="freestyle-topic"
								type="text"
								value={topic}
								onChange={(event) => setTopic(event.target.value)}
								maxLength={90}
								placeholder="e.g. My morning, What happened yesterday, A café…"
								className="q-field mt-1.5 w-full font-prose text-[15px]"
								data-testid="freestyle-topic"
							/>
						</div>

						<div className="mt-6 flex flex-wrap items-center gap-3">
							<button
								type="button"
								disabled={plan.bars.length === 0 || loadingPlan}
								onClick={() => void startRun(1)}
								className={PRIMARY}
								data-testid="freestyle-start"
							>
								<MicIcon className="size-4" />
								<CapLabel>
									{config.bpm
										? `Start ${plan.bars.length} bars (${clockOf(targetSec)})`
										: `Start ${plan.bars.length} untimed bars`}
								</CapLabel>
								<kbd className={cn(KBD, "hidden bg-white/15 text-current shadow-none pointer-fine:inline-flex")}>
									Enter
								</kbd>
							</button>
							<span className="font-ui text-xs text-ink-3">
								{plan.stt ? "Mic + transcript check ready" : "Timer & voice flow run locally without STT key"}
							</span>
						</div>
					</section>

					<SourcesNote feature="speak-freestyle" className="mt-8" />
				</div>
			</div>
		</TaskFrame>
	);
}
