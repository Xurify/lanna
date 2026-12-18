"use client";
import { saveSpeakPractice } from "@/components/speak/ladder-progress";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { FastForwardIcon, LoaderCircleIcon, RepeatIcon, SquareIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { SelfTalkDeck } from "@/components/speak/self-talk-deck";
import { SpeechDebriefView, type TargetWordChip } from "@/components/speak/speech-debrief";
import { CapLabel } from "@/components/ui/cap-label";
import { QUIET } from "@/components/ui/learn-buttons";
import {
	COLUMN,
	Centered,
	Dock,
	EnterHint,
	PracticeCard,
	PRIMARY,
	SECONDARY,
	SentenceRow,
	SentenceRows,
	TaskEnd,
	TaskFrame,
	TaskTop,
	endEnterBlocked,
	onFocusedControl,
} from "@/components/task-frame";
import { speak, stopPageSpeech, stopSpeaking, useActiveLanguage } from "@/components/speech";
import { Recorder, micSupported, transcribeClip } from "@/components/speak/recorder";
import {
	SELF_TALK_CATEGORIES,
	SELF_TALK_PROMPTS,
	analyzeSpeechFlow,
	computePassDelta,
	getSelfTalkPromptById,
	type FlowSample,
	type FlowSummary,
	type PassDelta,
	type PassSnapshot,
	type SelfTalkPrompt,
	type SpeechDebrief,
	type UsefulChunk,
} from "@/src/core";

type Phase = "pick" | "talking" | "saving" | "done";

interface Outcome {
	pass: 1 | 2;
	xp: number;
	wpm: number;
	metTarget: boolean;
	activeSec: number;
	usedWords: UsefulChunk[];
	transcript: string;
	transcribeError?: string;
	flow: FlowSummary;
	audioUrl: string | null;
	debrief: SpeechDebrief | null;
	delta: PassDelta | null;
}

const LONGEST_TAKE_MS = 300_000;
const SAMPLE_INTERVAL_MS = 100;
const VOICE_ACTIVE_LEVEL = 0.22;

const categoryLabel = (prompt: SelfTalkPrompt) =>
	SELF_TALK_CATEGORIES.find((category) => category.id === prompt.category)?.label ?? "";

function clockOf(seconds: number): string {
	const safe = Math.max(0, Math.round(seconds));
	return `${Math.floor(safe / 60)}:${String(safe % 60).padStart(2, "0")}`;
}

function stripEllipsis(text: string): string {
	return text.replace(/…/g, "").trim();
}

function stopTimer(timer: { current: ReturnType<typeof setInterval> | null }) {
	if (timer.current) clearInterval(timer.current);
	timer.current = null;
}

export function SelfTalkPlayer({ initialPromptId }: { initialPromptId?: string | null }) {
	const lang = useActiveLanguage();
	const router = useRouter();
	const [phase, setPhase] = useState<Phase>("pick");
	const [selected, setSelected] = useState(
		() => getSelfTalkPromptById(initialPromptId ?? "")?.id ?? SELF_TALK_PROMPTS[0]!.id,
	);
	const prompt = getSelfTalkPromptById(selected) ?? SELF_TALK_PROMPTS[0]!;
	const [pass, setPass] = useState<1 | 2>(1);
	const [elapsed, setElapsed] = useState(0);
	const [level, setLevel] = useState(0);
	const [listening, setListening] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const [passOneSnapshot, setPassOneSnapshot] = useState<PassSnapshot | null>(null);
	const [outcome, setOutcome] = useState<Outcome | null>(null);
	const recorder = useRef<Recorder | null>(null);
	const timer = useRef<ReturnType<typeof setInterval> | null>(null);
	const sampleTimer = useRef<ReturnType<typeof setInterval> | null>(null);
	const startedAtRef = useRef(0);
	const levelRef = useRef(0);
	const samplesRef = useRef<FlowSample[]>([]);
	const elapsedRef = useRef(0);
	const audioUrlRef = useRef<string | null>(null);
	const finishRef = useRef<() => Promise<void>>(async () => {});

	const activeTargetSec = pass === 2 ? Math.max(25, Math.round(prompt.targetSec * 0.7)) : prompt.targetSec;

	const revokeAudio = useCallback(() => {
		if (audioUrlRef.current) {
			URL.revokeObjectURL(audioUrlRef.current);
			audioUrlRef.current = null;
		}
	}, []);

	useEffect(
		() => () => {
			stopTimer(timer);
			stopTimer(sampleTimer);
			stopPageSpeech();
			recorder.current?.cancel();
			revokeAudio();
		},
		[revokeAudio],
	);

	const start = useCallback(
		async (runPass: 1 | 2 = 1) => {
			stopSpeaking();
			revokeAudio();
			setError(null);
			setOutcome(null);
			setPass(runPass);
			if (runPass === 1) setPassOneSnapshot(null);
			elapsedRef.current = 0;
			startedAtRef.current = Date.now();
			levelRef.current = 0;
			samplesRef.current = [];
			setElapsed(0);
			setPhase("talking");
			stopTimer(timer);
			stopTimer(sampleTimer);
			timer.current = setInterval(() => {
				elapsedRef.current += 1;
				setElapsed(elapsedRef.current);
			}, 1000);
			sampleTimer.current = setInterval(() => {
				const atMs = Date.now() - startedAtRef.current;
				samplesRef.current.push({ atMs, active: levelRef.current >= VOICE_ACTIVE_LEVEL });
			}, SAMPLE_INTERVAL_MS);
			if (!micSupported()) {
				setError(
					"This browser gives no microphone access. Talk out loud anyway: the clock counts, nothing is transcribed.",
				);
				return;
			}
			const rec = new Recorder();
			try {
				await rec.start({
					onLevel: (nextLevel) => {
						levelRef.current = nextLevel;
						setLevel(nextLevel);
					},
					maxMs: LONGEST_TAKE_MS,
					onAutoStop: () => void finishRef.current(),
				});
				recorder.current = rec;
				setListening(true);
			} catch {
				setError("The microphone was not allowed. Talk out loud anyway: the clock counts, nothing is transcribed.");
			}
		},
		[revokeAudio],
	);

	const cancel = useCallback(() => {
		stopTimer(timer);
		stopTimer(sampleTimer);
		recorder.current?.cancel();
		recorder.current = null;
		setListening(false);
		setLevel(0);
		setPhase("pick");
	}, []);

	const finish = useCallback(async () => {
		stopTimer(timer);
		stopTimer(sampleTimer);
		const seconds = elapsedRef.current;
		const totalMs = Math.max(1000, Date.now() - startedAtRef.current);
		const flow = analyzeSpeechFlow(samplesRef.current, totalMs);
		const rec = recorder.current;
		recorder.current = null;
		setListening(false);
		setLevel(0);
		setPhase("saving");
		let transcript = "";
		let transcribeError: string | undefined;
		let clipUrl: string | null = null;
		if (rec) {
			try {
				const clip = await rec.stop();
				if (clip.ms >= 300) {
					clipUrl = URL.createObjectURL(clip.wav);
					audioUrlRef.current = clipUrl;
				}
				transcript = await transcribeClip(clip.wav, lang?.code);
			} catch (err) {
				transcript = "";
				transcribeError = err instanceof Error ? err.message : String(err);
			}
		}
		try {
			const response = await fetch("/api/speak/self-talk", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({
					promptId: prompt.id,
					activeSec: seconds,
					transcript,
					longestPauseMs: flow.longestPauseMs,
					tz: new Date().getTimezoneOffset(),
				}),
			});
			const data = (await response.json().catch(() => ({}))) as {
				xp?: number;
				wpm?: number;
				metTarget?: boolean;
				activeSec?: number;
				usedWords?: UsefulChunk[];
				debrief?: SpeechDebrief;
				message?: string;
			};
			if (!response.ok) throw new Error(data.message ?? `HTTP ${response.status}`);
			const usedWords = data.usedWords ?? [];
			if (seconds > 0) void saveSpeakPractice("/speak/self-talk");
			const snapshot: PassSnapshot = {
				wpm: data.wpm ?? 0,
				talkingShare: flow.talkingShare,
				longestPauseMs: flow.longestPauseMs,
				targetsHit: usedWords.length,
				targetsTotal: prompt.suggestedWords.length,
			};
			const delta = pass === 2 && passOneSnapshot ? computePassDelta(passOneSnapshot, snapshot) : null;
			if (pass === 1) setPassOneSnapshot(snapshot);
			setOutcome({
				pass,
				xp: data.xp ?? 0,
				wpm: data.wpm ?? 0,
				metTarget: !!data.metTarget,
				activeSec: data.activeSec ?? seconds,
				usedWords,
				transcript,
				...(transcribeError ? { transcribeError } : {}),
				flow,
				audioUrl: clipUrl,
				debrief: data.debrief ?? null,
				delta,
			});
			setPhase("done");
		} catch (err) {
			setError(`Not saved: ${err instanceof Error ? err.message : String(err)}`);
			setPhase("pick");
		}
	}, [prompt.id, prompt.suggestedWords.length, lang?.code, pass, passOneSnapshot]);
	finishRef.current = finish;

	useEffect(() => {
		const onKey = (event: KeyboardEvent) => {
			if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) return;
			if (event.metaKey || event.ctrlKey || event.altKey) return;
			if (phase === "pick") {
				if (event.key === "ArrowDown" || event.key === "ArrowUp") {
					event.preventDefault();
					const currentIndex = SELF_TALK_PROMPTS.findIndex((item) => item.id === selected);
					const next =
						SELF_TALK_PROMPTS[
							(currentIndex + (event.key === "ArrowDown" ? 1 : SELF_TALK_PROMPTS.length - 1)) % SELF_TALK_PROMPTS.length
						];
					if (next) {
						setSelected(next.id);
					}
				} else if (event.key === "Enter") {
					const target = event.target instanceof HTMLElement ? event.target : null;
					if (
						target &&
						(target instanceof HTMLAnchorElement || (target instanceof HTMLButtonElement && !target.dataset.promptRow))
					)
						return;
					event.preventDefault();
					void start(1);
				} else if (event.key === "Escape") router.push("/speak");
			} else if (phase === "talking") {
				if (onFocusedControl(event)) return;
				if (event.key === " " || event.key === "Enter") {
					event.preventDefault();
					void finish();
				} else if (event.key === "Escape") cancel();
			} else if (phase === "done") {
				if (event.key === "Enter" && !endEnterBlocked(event)) {
					event.preventDefault();
					if (outcome?.pass === 1) void start(2);
					else router.push("/");
				} else if (event.key === "Escape" && !onFocusedControl(event)) router.push("/speak");
			}
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, [phase, selected, outcome?.pass, start, finish, cancel, router]);

	if (phase === "saving")
		return (
			<TaskFrame>
				<Centered testId="self-talk-saving">
					<p className="flex items-center justify-center gap-3 font-ui text-sm text-muted-foreground">
						<LoaderCircleIcon className="size-5 animate-spin" />
						<CapLabel>Listening back to what you said…</CapLabel>
					</p>
				</Centered>
			</TaskFrame>
		);

	if (phase === "done" && outcome)
		return (
			<EndScreen prompt={prompt} outcome={outcome} onAgain={() => setPhase("pick")} onPassTwo={() => void start(2)} />
		);

	if (phase === "talking")
		return (
			<TaskFrame strip={false}>
				<TaskTop
					progress={Math.min(1, elapsed / activeTargetSec)}
					label="Time said out loud"
					count={`${clockOf(elapsed)} / ${clockOf(activeTargetSec)}`}
					onLeave={cancel}
				/>
				<div className="flex flex-1 flex-col overflow-y-auto pt-4 pb-8">
					<div className={COLUMN}>
						<PracticeCard
							icon="speak"
							title={pass === 2 ? "On your own · Pass 2" : "On your own"}
							sub={`${categoryLabel(prompt)} · ${prompt.level}`}
						>
							<h1
								className="font-prose text-[28px] font-semibold leading-tight tracking-[-0.015em] text-foreground"
								lang={lang?.code}
							>
								{prompt.prompt}
							</h1>
							<p className="mt-1.5 font-prose text-[15px] text-ink-3">{prompt.promptEn}</p>
							<Help prompt={prompt} lang={lang?.code} stuck />
						</PracticeCard>
						{error && (
							<p
								className="mt-6 rounded-xl bg-well px-4 py-3 font-prose text-sm text-ink-2"
								role="status"
								data-testid="self-talk-error"
							>
								{error}
							</p>
						)}
					</div>
				</div>
				<Dock testId="self-talk-dock">
					<div className={cn(COLUMN, "flex min-h-24 items-center gap-4 py-4")}>
						<span className="relative flex size-[84px] shrink-0 items-center justify-center">
							<svg viewBox="0 0 84 84" className="absolute inset-0 -rotate-90" aria-hidden="true">
								<circle cx="42" cy="42" r="39" className="fill-none stroke-well" strokeWidth="3" />
								<circle
									cx="42"
									cy="42"
									r="39"
									pathLength={1}
									strokeDasharray="1 1"
									strokeDashoffset={1 - Math.min(1, elapsed / activeTargetSec)}
									strokeLinecap="round"
									className={cn(
										"fill-none transition-[stroke-dashoffset] duration-700 ease-linear",
										elapsed >= activeTargetSec ? "stroke-teal-2" : "stroke-teal",
									)}
									strokeWidth="3"
								/>
							</svg>
							<button
								type="button"
								onClick={() => void finish()}
								aria-label="Done talking"
								className={cn(
									"lanna-press relative flex size-16 shrink-0 items-center justify-center rounded-full text-sun-ink",
									listening ? "bg-miss" : "bg-teal hover:bg-teal-2",
								)}
								data-testid="self-talk-stop"
							>
								{listening && (
									<span
										className="absolute inset-0 rounded-full bg-miss/40 motion-reduce:hidden"
										style={{ transform: `scale(${1 + level * 0.6})` }}
										aria-hidden="true"
									/>
								)}
								<SquareIcon className="relative size-6 fill-current" />
							</button>
						</span>
						<div className="min-w-0 flex-1">
							{listening ? (
								<Meter level={level} />
							) : (
								<p className="font-ui text-sm font-[600] text-foreground">Talking out loud</p>
							)}
							<p className="mt-0.5 font-prose text-xs text-muted-foreground">
								<span className="pointer-coarse:hidden">Space or Enter when you are done · Escape throws it away</span>
								<span className="hidden pointer-coarse:inline">Tap the square when you are done</span>
							</p>
						</div>
						<p
							className={cn(
								"shrink-0 font-ui text-[22px] font-[600] tracking-[-0.02em] tabular-nums",
								elapsed >= activeTargetSec ? "text-teal-2" : "text-foreground",
							)}
							aria-live="off"
							data-testid="self-talk-clock"
						>
							{clockOf(elapsed)}
						</p>
					</div>
				</Dock>
			</TaskFrame>
		);

	return (
		<SelfTalkDeck
			selected={prompt.id}
			onSelect={setSelected}
			onStart={() => void start(1)}
			lang={lang?.code}
			error={error}
		/>
	);
}

function Help({ prompt, lang, stuck = false }: { prompt: SelfTalkPrompt; lang?: string; stuck?: boolean }) {
	if (prompt.starters.length === 0 && prompt.suggestedWords.length === 0) return null;
	return (
		<>
			<div className="mt-7">
				<h3 className="q-sh !mb-0">{stuck ? "If you get stuck" : "To get you started"}</h3>
				<SentenceRows>
					{prompt.starters.map((starter) => (
						<SentenceRow
							key={starter.sk}
							sentence={starter.sk}
							lang={lang}
							translation={starter.en}
							onPlay={() => void speak(stripEllipsis(starter.sk)).catch(() => {})}
						/>
					))}
				</SentenceRows>
			</div>
			<div className="mt-5">
				<h3 className="q-sh">Words you might need</h3>
				<WordList words={prompt.suggestedWords} lang={lang} />
			</div>
		</>
	);
}

function WordList({ words, lang, used }: { words: UsefulChunk[]; lang?: string; used?: Set<string> }) {
	return (
		<ul className="flex flex-wrap gap-2">
			{words.map((word) => {
				const hit = used?.has(word.sk);
				return (
					<li key={word.sk}>
						<button
							type="button"
							onClick={() => void speak(word.sk).catch(() => {})}
							aria-label={`Play: ${word.sk}, ${word.en}`}
							className={cn(
								"lanna-press flex items-baseline gap-1.5 rounded-md px-2.5 py-1 transition-colors pointer-coarse:py-2",
								hit ? "bg-teal-wash text-teal-2" : "bg-well text-foreground hover:bg-well-2",
							)}
						>
							<span className="font-prose text-base font-[550]" lang={lang}>
								{word.sk}
							</span>
							<span className={cn("font-prose text-[13px]", hit ? "text-teal-2" : "text-ink-3")}>{word.en}</span>
						</button>
					</li>
				);
			})}
		</ul>
	);
}

function Meter({ level }: { level: number }) {
	const cells = 24;
	const lit = Math.round(level * cells);
	return (
		<div
			className="flex h-6 items-center gap-0.5"
			role="img"
			aria-label="Microphone level"
			data-testid="self-talk-meter"
		>
			{Array.from({ length: cells }, (_, index) => {
				const scale = index < lit ? 0.3 + 0.7 * Math.min(1, (index + 1) / cells + 0.3) : 0.3;
				return (
					<span
						key={index}
						className={cn(
							"h-5 w-1.5 origin-center rounded-sm transition-transform duration-75 ease-out",
							index < lit ? "bg-teal" : "bg-accent",
						)}
						style={{ transform: `scaleY(${scale})` }}
					/>
				);
			})}
		</div>
	);
}

function EndScreen({
	prompt,
	outcome,
	onAgain,
	onPassTwo,
}: {
	prompt: SelfTalkPrompt;
	outcome: Outcome;
	onAgain: () => void;
	onPassTwo: () => void;
}) {
	const lang = useActiveLanguage();
	const usedSet = new Set(outcome.usedWords.map((word) => word.sk));
	const targetChips: TargetWordChip[] = prompt.suggestedWords.map((word) => ({
		label: word.sk,
		gloss: word.en,
		hit: usedSet.has(word.sk),
	}));
	const tighterSec = Math.max(25, Math.round(prompt.targetSec * 0.7));

	return (
		<TaskFrame>
			<TaskEnd
				testId="self-talk-end"
				animate={false}
				hint={<EnterHint>{outcome.pass === 1 ? "for tighter second pass" : "for Today"}</EnterHint>}
				actions={
					<>
						<Link href="/" className={QUIET}>
							<CapLabel>Today</CapLabel>
						</Link>
						<button type="button" onClick={onAgain} className={SECONDARY} data-testid="self-talk-again">
							<RepeatIcon className="size-4" />
							<CapLabel>Another topic</CapLabel>
						</button>
						{outcome.pass === 1 ? (
							<button type="button" onClick={onPassTwo} className={PRIMARY} data-testid="self-talk-pass-two">
								<FastForwardIcon className="size-4" />
								<CapLabel>Say it again in {clockOf(tighterSec)}</CapLabel>
							</button>
						) : (
							<Link href="/" className={PRIMARY}>
								<CapLabel>Today</CapLabel>
							</Link>
						)}
					</>
				}
			>
				<SpeechDebriefView
					eyebrow={`Speak · ${prompt.title} · Pass ${outcome.pass}`}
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
					transcriptTestId="self-talk-transcript"
				/>
				{prompt.suggestedWords.length > 0 && (
					<div className="mt-7">
						<h2 className="q-sh">{outcome.transcript.length > 0 ? "Topic words (used in teal)" : "Topic words"}</h2>
						<WordList words={prompt.suggestedWords} lang={lang?.code} used={usedSet} />
					</div>
				)}
			</TaskEnd>
		</TaskFrame>
	);
}
