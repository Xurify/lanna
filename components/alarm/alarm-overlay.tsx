"use client";

import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
	AlarmClockIcon,
	ArrowRightIcon,
	CheckCircle2Icon,
	LightbulbIcon,
	LoaderCircleIcon,
	ShieldAlertIcon,
	Volume2Icon,
	VolumeXIcon,
} from "lucide-react";
import {
	alarmClockString,
	belongsToLayoutAccent,
	DEFAULT_EMERGENCY_HOLD_SECONDS,
	DEFAULT_IDLE_RERING_SECONDS,
	type AnswerVerdict,
	type LanguageInfo,
	type MissReason,
	type Span,
} from "@/src/core";
import { deviceLanguageQuery, readHiddenLanguages, useHiddenLanguages } from "@/components/hidden-languages";
import { cn } from "@/lib/utils";
import { CapLabel } from "@/components/ui/cap-label";
import { CountryFlag } from "@/components/ui/country-flag";
import { DiacriticBar } from "@/components/diacritic-bar";
import { MissWhy } from "@/components/miss-why";
import { PlayButton, prefetchSpeech, speak, stopSpeaking } from "@/components/speech";
import { sfx } from "@/components/lesson/sound";
import { startAlarmSound, stopAlarmSound, unlockAlarmAudio } from "./alarm-audio.ts";
import type { ActiveAlarmSession } from "./alarm-bus.ts";

interface DrillItem {
	id: string;
	source: "review" | "blitz";
	languageId: string;
	cardId?: string;
	unit?: string;
	slug: string;
	lemma: string;
	gloss: string;
	sentence: string;
	translation: string;
	pieces: string[];
	gaps: string[];
	answer: string;
	alternatives?: readonly string[];
	spans?: Span[];
	form?: string;
}

interface DrillResponse {
	languageId: string;
	languageName: string;
	languageEndonym: string;
	languageCode: string;
	languageTag: string;
	mixedLanguages: boolean;
	languages: Record<string, LanguageInfo>;
	items: DrillItem[];
	reviewCount: number;
	blitzCount: number;
}

interface RecordedBlitzRep {
	itemId: string;
	slug: string;
	languageId: string;
	unit?: string;
	verdict: AnswerVerdict;
	given: string;
	answer: string;
	sentence: string;
	translation: string;
	lemma: string;
	gloss: string;
	latencyMs: number;
	assisted: boolean;
}

interface FeedbackState {
	verdict: AnswerVerdict;
	expected: string;
	accepted: boolean;
	given: string;
	reason?: MissReason;
}

const VOICE_KEY = "lanna:alarm-voice";
const MIN_FEEDBACK_MS = 900;
const MAX_SPEECH_WAIT_MS = 8000;
const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function readVoiceOn(): boolean {
	try {
		return localStorage.getItem(VOICE_KEY) !== "off";
	} catch {
		return true;
	}
}

function writeVoiceOn(on: boolean): void {
	try {
		localStorage.setItem(VOICE_KEY, on ? "on" : "off");
	} catch {}
}

type OverlayPhase = "ringing" | "drilling" | "done";

export function AlarmOverlay({
	session,
	emergencyHoldSeconds = DEFAULT_EMERGENCY_HOLD_SECONDS,
	idleReRingSeconds = DEFAULT_IDLE_RERING_SECONDS,
	onDismiss,
}: {
	session: ActiveAlarmSession;
	emergencyHoldSeconds?: number;
	idleReRingSeconds?: number;
	onDismiss: () => void;
}) {
	const router = useRouter();
	const { alarm, testMode } = session;
	const targetCorrect = alarm.requiredCorrect;

	const [phase, setPhase] = useState<OverlayPhase>("ringing");
	const [clockNow, setClockNow] = useState(() => alarmClockString(new Date()));
	const [audioBlocked, setAudioBlocked] = useState(false);
	const [alarmRinging, setAlarmRinging] = useState(true);
	const [idleRemaining, setIdleRemaining] = useState<number>(idleReRingSeconds);

	const hidden = useHiddenLanguages();
	const [pool, setPool] = useState<{ hidden: readonly string[]; drill: DrillResponse } | null>(null);
	const drill = pool?.hidden === hidden ? pool.drill : null;
	const drillRequest = useRef<AbortController | null>(null);
	const [loadingDrill, setLoadingDrill] = useState(true);
	const [drillError, setDrillError] = useState<string | null>(null);

	const [itemIndex, setItemIndex] = useState(0);
	const [correctCount, setCorrectCount] = useState(0);
	const [attemptsCount, setAttemptsCount] = useState(0);
	const [answerText, setAnswerText] = useState("");
	const [baseFormShown, setBaseFormShown] = useState(false);
	const [submitting, setSubmitting] = useState(false);
	const [feedback, setFeedback] = useState<FeedbackState | null>(null);

	const [holdProgress, setHoldProgress] = useState(0);
	const [emergencyStopped, setEmergencyStopped] = useState(false);

	const inputRef = useRef<HTMLInputElement | null>(null);
	const lastActivityRef = useRef<number>(Date.now());
	const itemStartedAtRef = useRef<number>(Date.now());
	const drillStartedAtRef = useRef<number>(Date.now());
	const activeMsRef = useRef<number>(0);
	const blitzRepsRef = useRef<RecordedBlitzRep[]>([]);
	const completionClientIdRef = useRef<string>(`alarm-${session.triggeredAt}-${alarm.id}`);
	const holdIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
	const pendingContinueRef = useRef(0);
	const [voiceOn, setVoiceOn] = useState(readVoiceOn);
	const completedRef = useRef<boolean>(false);

	const currentItem = useMemo(() => {
		if (!drill || drill.items.length === 0) return null;
		return drill.items[itemIndex % drill.items.length] ?? null;
	}, [drill, itemIndex]);

	const currentLanguage = useMemo(() => {
		if (!drill || !currentItem) return null;
		return drill.languages?.[currentItem.languageId] ?? null;
	}, [drill, currentItem]);

	const loadDrill = useCallback(async () => {
		drillRequest.current?.abort();
		const controller = new AbortController();
		drillRequest.current = controller;
		pendingContinueRef.current += 1;
		setLoadingDrill(true);
		setFeedback(null);
		setAnswerText("");
		setBaseFormShown(false);
		setItemIndex(0);
		stopSpeaking();
		itemStartedAtRef.current = Date.now();
		setDrillError(null);
		try {
			const timezoneOffset = new Date().getTimezoneOffset();
			const query = deviceLanguageQuery(
				{
					count: String(targetCorrect),
					tz: String(timezoneOffset),
				},
				hidden,
			);
			const response = await fetch(`/api/alarm/drill?${query}`, {
				cache: "no-store",
				signal: AbortSignal.any([controller.signal, AbortSignal.timeout(20_000)]),
			});
			if (!response.ok) throw new Error("Could not load wake-up drill items");
			const data = (await response.json()) as DrillResponse;
			if (controller.signal.aborted || hidden !== readHiddenLanguages()) return;
			if (!data.items || data.items.length === 0) {
				throw new Error("No drill sentences available. Set up or show a language on this device.");
			}
			setPool({ hidden, drill: data });
		} catch (error) {
			if (!controller.signal.aborted)
				setDrillError(error instanceof Error ? error.message : "Could not load wake-up drill");
		} finally {
			if (!controller.signal.aborted) setLoadingDrill(false);
		}
	}, [targetCorrect, hidden]);

	useEffect(() => {
		if (!completedRef.current) void loadDrill();
		return () => {
			drillRequest.current?.abort();
		};
	}, [loadDrill]);

	useEffect(() => {
		const timer = setInterval(() => {
			setClockNow(alarmClockString(new Date()));
		}, 1000);
		return () => clearInterval(timer);
	}, []);

	useEffect(() => {
		let cancelled = false;
		void startAlarmSound(alarm.tone, { gradualRamp: alarm.gradualRamp, resetRamp: true }).then((result) => {
			if (!cancelled) setAudioBlocked(!result.playing);
		});
		return () => {
			cancelled = true;
			stopAlarmSound();
			stopSpeaking();
			pendingContinueRef.current += 1;
			if (holdIntervalRef.current) clearInterval(holdIntervalRef.current);
		};
	}, [alarm.tone, alarm.gradualRamp]);

	useEffect(() => {
		if (phase !== "drilling") return;
		const timer = setInterval(() => {
			const idleSeconds = Math.floor((Date.now() - lastActivityRef.current) / 1000);
			const remaining = Math.max(0, idleReRingSeconds - idleSeconds);
			setIdleRemaining(remaining);
			if (remaining === 0 && !alarmRinging) {
				setAlarmRinging(true);
				void startAlarmSound(alarm.tone, { gradualRamp: false, resetRamp: false }).then((result) => {
					setAudioBlocked(!result.playing);
				});
			}
		}, 1000);
		return () => clearInterval(timer);
	}, [phase, idleReRingSeconds, alarmRinging, alarm.tone]);

	useEffect(() => {
		if (phase === "drilling" && !feedback && !loadingDrill) {
			inputRef.current?.focus();
		}
	}, [phase, itemIndex, feedback, loadingDrill]);

	const noteInteraction = useCallback(() => {
		lastActivityRef.current = Date.now();
		setIdleRemaining(idleReRingSeconds);
		if (phase === "drilling" && alarmRinging) {
			stopAlarmSound();
			setAlarmRinging(false);
		}
	}, [idleReRingSeconds, phase, alarmRinging]);

	const handleEnableAudio = async () => {
		const unlocked = await unlockAlarmAudio();
		if (!unlocked) return;
		setAudioBlocked(false);
		if (alarmRinging && phase !== "done") {
			await startAlarmSound(alarm.tone, { gradualRamp: alarm.gradualRamp, resetRamp: false });
		}
	};

	const handleStartDrill = async () => {
		await unlockAlarmAudio();
		stopAlarmSound();
		setAudioBlocked(false);
		setAlarmRinging(false);
		lastActivityRef.current = Date.now();
		itemStartedAtRef.current = Date.now();
		drillStartedAtRef.current = Date.now();
		setIdleRemaining(idleReRingSeconds);
		setPhase("drilling");
	};

	const finishAlarm = useCallback(
		async (emergency: boolean) => {
			if (completedRef.current) return;
			completedRef.current = true;
			pendingContinueRef.current += 1;
			stopAlarmSound();
			stopSpeaking();
			setAlarmRinging(false);
			setEmergencyStopped(emergency);
			void window.lanna?.alarm?.stop?.().catch(() => {});

			if (!emergency && !testMode && blitzRepsRef.current.length > 0) {
				const totalMs = Math.max(1000, Date.now() - drillStartedAtRef.current);
				const timezoneOffset = new Date().getTimezoneOffset();
				void fetch("/api/alarm/complete", {
					method: "POST",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify({
						blitzReps: blitzRepsRef.current,
						ms: totalMs,
						activeMs: Math.min(totalMs, Math.max(activeMsRef.current, 1000)),
						tz: timezoneOffset,
						clientId: completionClientIdRef.current,
					}),
				}).catch(() => {});
			}

			if (!emergency) {
				sfx.done();
				window.dispatchEvent(new Event("lanna:review-changed"));
			}
			setPhase("done");
		},
		[testMode],
	);

	const advanceToNextItem = useCallback(() => {
		pendingContinueRef.current += 1;
		stopSpeaking();
		setFeedback(null);
		setAnswerText("");
		setBaseFormShown(false);
		setItemIndex((previous) => previous + 1);
		itemStartedAtRef.current = Date.now();
		lastActivityRef.current = Date.now();
		setIdleRemaining(idleReRingSeconds);
	}, [idleReRingSeconds]);

	const toggleVoice = () => {
		noteInteraction();
		if (voiceOn) stopSpeaking();
		writeVoiceOn(!voiceOn);
		setVoiceOn(!voiceOn);
	};

	const continueFromFeedback = () => {
		if (correctCount >= targetCorrect) void finishAlarm(false);
		else advanceToNextItem();
	};

	useEffect(() => {
		if (voiceOn && phase === "drilling" && currentItem && currentLanguage)
			prefetchSpeech(currentItem.sentence, currentLanguage.code);
	}, [voiceOn, phase, currentItem, currentLanguage]);

	const handleSubmitAnswer = async (event?: React.FormEvent) => {
		event?.preventDefault();
		if (phase !== "drilling" || !currentItem || submitting || hidden !== readHiddenLanguages()) return;

		if (feedback) {
			continueFromFeedback();
			return;
		}

		const trimmed = answerText.trim();
		if (!trimmed) return;

		noteInteraction();
		setSubmitting(true);
		const latencyMs = Math.max(200, Math.min(90_000, Date.now() - itemStartedAtRef.current));
		activeMsRef.current += latencyMs;

		try {
			const timezoneOffset = new Date().getTimezoneOffset();
			const gradedAs = testMode && currentItem.source === "review" ? "blitz" : currentItem.source;
			const response = await fetch("/api/alarm/answer", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({
					source: gradedAs,
					cardId: currentItem.cardId,
					expected: currentItem.answer,
					alternatives: currentItem.alternatives,
					given: trimmed,
					spans: currentItem.spans,
					ms: latencyMs,
					activeMs: latencyMs,
					tz: timezoneOffset,
					languageId: currentItem.languageId,
					...(baseFormShown ? { hints: 2 } : {}),
					...(gradedAs === "blitz"
						? {
								target: {
									slug: currentItem.slug,
									lemma: currentItem.lemma,
									gloss: currentItem.gloss,
									sentence: currentItem.sentence,
									at: currentItem.spans?.[0]?.[0] ?? currentItem.pieces[0]?.length ?? 0,
								},
							}
						: {}),
				}),
			});
			if (!response.ok) throw new Error("Could not check answer");
			const outcome = (await response.json()) as {
				verdict: AnswerVerdict;
				expected: string;
				accepted: boolean;
				reason?: MissReason;
			};

			if (hidden !== readHiddenLanguages() || completedRef.current) return;
			if (!testMode && currentItem.source === "blitz") {
				blitzRepsRef.current.push({
					itemId: currentItem.id,
					slug: currentItem.slug,
					languageId: currentItem.languageId,
					unit: currentItem.unit,
					verdict: outcome.verdict,
					given: trimmed,
					answer: currentItem.answer,
					sentence: currentItem.sentence,
					translation: currentItem.translation,
					lemma: currentItem.lemma,
					gloss: currentItem.gloss,
					latencyMs,
					assisted: baseFormShown,
				});
			}

			setAttemptsCount((count) => count + 1);
			setFeedback({
				verdict: outcome.verdict,
				expected: outcome.expected || currentItem.answer,
				accepted: outcome.accepted,
				given: trimmed,
				...(outcome.reason ? { reason: outcome.reason } : {}),
			});

			const spoken = voiceOn
				? speak(currentItem.sentence, currentLanguage ?? undefined).catch(() => {})
				: Promise.resolve();
			if (outcome.accepted) {
				const nextCorrect = correctCount + 1;
				setCorrectCount(nextCorrect);
				if (outcome.verdict === "exact") sfx.right(nextCorrect);
				else sfx.almost();

				const pending = ++pendingContinueRef.current;
				void Promise.all([wait(MIN_FEEDBACK_MS), Promise.race([spoken, wait(MAX_SPEECH_WAIT_MS)])]).then(() => {
					if (pendingContinueRef.current !== pending) return;
					if (nextCorrect >= targetCorrect) void finishAlarm(false);
					else advanceToNextItem();
				});
			} else {
				sfx.wrong();
			}
		} catch {
			setDrillError("Could not grade your answer. Try submitting again.");
		} finally {
			setSubmitting(false);
		}
	};

	const stopEmergencyHold = useCallback(() => {
		if (holdIntervalRef.current) {
			clearInterval(holdIntervalRef.current);
			holdIntervalRef.current = null;
		}
		setHoldProgress(0);
	}, []);

	const startEmergencyHold = useCallback(() => {
		if (holdIntervalRef.current || phase === "done") return;
		const holdMs = emergencyHoldSeconds * 1000;
		const startedAt = Date.now();
		holdIntervalRef.current = setInterval(() => {
			const progress = Math.min(1, (Date.now() - startedAt) / holdMs);
			setHoldProgress(progress);
			if (progress >= 1) {
				stopEmergencyHold();
				void finishAlarm(true);
			}
		}, 50);
	}, [emergencyHoldSeconds, finishAlarm, phase, stopEmergencyHold]);

	const progressRatio = Math.min(1, correctCount / Math.max(1, targetCorrect));
	const showIdleWarning = phase === "drilling" && !alarmRinging && idleRemaining <= 10;

	return (
		<div
			role="alertdialog"
			aria-modal="true"
			aria-labelledby="wake-alarm-title"
			data-testid="wake-alarm-overlay"
			className="fixed inset-0 z-[100] flex flex-col justify-between overflow-y-auto bg-background text-foreground"
		>
			<header className="mx-auto flex w-full max-w-[640px] items-center justify-between gap-3 px-6 pt-6">
				<div className="flex min-w-0 items-center gap-2.5 text-sm font-medium text-ink-2">
					<AlarmClockIcon className="size-4 shrink-0 text-teal" aria-hidden="true" />
					{(currentItem?.languageId ?? (drill && !drill.mixedLanguages ? drill.languageId : undefined)) && (
						<CountryFlag
							lang={currentItem?.languageId ?? drill!.languageId}
							className="h-3.5 w-5 shrink-0 rounded-[2px]"
						/>
					)}
					<CapLabel className="overflow-x-clip text-ellipsis whitespace-nowrap">
						{alarm.label || "Wake-up alarm"}
					</CapLabel>
					{testMode && (
						<span className="rounded-md bg-well px-2 py-0.5 text-xs text-ink-3" data-testid="alarm-test-badge">
							Test
						</span>
					)}
				</div>
				<div className="flex items-center gap-2 text-sm tabular-nums text-ink-3">
					{phase !== "done" && (
						<span className="inline-flex items-center gap-1.5">
							{alarmRinging ? (
								<Volume2Icon className="size-4 text-teal" aria-hidden="true" />
							) : (
								<VolumeXIcon className="size-4 text-ink-3" aria-hidden="true" />
							)}
							<CapLabel>{alarmRinging ? "Ringing" : "Paused"}</CapLabel>
						</span>
					)}
					<span className="font-medium text-foreground">{clockNow}</span>
				</div>
			</header>

			<main className="mx-auto flex w-full max-w-[640px] flex-1 flex-col justify-center px-6 py-8">
				{phase === "ringing" && (
					<div className="flex flex-col gap-6" data-testid="alarm-ringing-view">
						<div>
							<p
								className="text-[64px] leading-none font-semibold tracking-tight tabular-nums text-foreground sm:text-[80px]"
								data-testid="alarm-clock-display"
							>
								{clockNow}
							</p>
							<h1 id="wake-alarm-title" className="mt-4 text-2xl font-semibold text-foreground">
								{alarm.label || "Time to wake up"}
							</h1>
							<p className="mt-2 text-base leading-relaxed text-ink-2">
								Get {targetCorrect} retrieval {targetCorrect === 1 ? "rep" : "reps"} right
								{drill ? ` in ${drill.languageName}` : ""} to turn off the alarm.
							</p>
						</div>

						{audioBlocked && (
							<button
								type="button"
								onClick={() => void handleEnableAudio()}
								className="flex min-h-11 items-center justify-center gap-2 rounded-xl border border-border bg-well px-4 py-2.5 text-sm font-medium text-foreground transition-colors hover:bg-well-2"
							>
								<Volume2Icon className="size-4 text-teal" aria-hidden="true" />
								<CapLabel>Tap to turn on alarm sound</CapLabel>
							</button>
						)}

						<div className="flex flex-col gap-3 pt-2">
							<button
								type="button"
								onClick={() => void handleStartDrill()}
								data-testid="alarm-start-drill"
								className="q-btn primary wide !h-12 !text-[15px]"
							>
								<CapLabel>Start wake-up drill</CapLabel>
								<ArrowRightIcon className="size-4" aria-hidden="true" />
							</button>
							<p className="text-xs leading-relaxed text-ink-3">
								No snooze. Sound pauses while you answer and starts again if you stop for {idleReRingSeconds} seconds.
							</p>
						</div>
					</div>
				)}

				{phase === "drilling" && (
					<div className="flex flex-col gap-6" data-testid="alarm-drill-view">
						<div className="flex flex-col gap-2">
							<div className="flex items-baseline justify-between gap-3">
								<h1 id="wake-alarm-title" className="text-base font-semibold text-foreground">
									<span className="tabular-nums">
										{correctCount} of {targetCorrect}
									</span>{" "}
									right
								</h1>
								<span className="text-xs tabular-nums text-ink-3" data-testid="alarm-idle-status">
									{alarmRinging
										? "Alarm ringing — type to pause"
										: showIdleWarning
											? `Sound resumes in ${idleRemaining} s`
											: (currentLanguage?.endonym ?? drill?.languageEndonym)}
								</span>
							</div>
							<div className="h-2 w-full overflow-hidden rounded-full bg-well">
								<div
									className="h-full w-full origin-left rounded-full bg-teal transition-transform duration-200 motion-reduce:transition-none"
									style={{ transform: `scaleX(${progressRatio})` }}
								/>
							</div>
						</div>

						{alarmRinging && (
							<div
								role="status"
								className="flex items-center justify-between gap-3 rounded-xl border border-border bg-well px-4 py-3 text-sm text-foreground"
							>
								<div className="flex items-center gap-2">
									<Volume2Icon className="size-4 shrink-0 text-teal" aria-hidden="true" />
									<CapLabel>Still awake? Keep going to keep the sound paused.</CapLabel>
								</div>
								{audioBlocked && (
									<button
										type="button"
										onClick={() => void handleEnableAudio()}
										className="q-btn sec !h-8 !px-3 !text-xs"
									>
										<CapLabel>Enable sound</CapLabel>
									</button>
								)}
							</div>
						)}

						{loadingDrill ? (
							<div className="flex items-center gap-2.5 rounded-2xl border border-border bg-card p-6 text-sm text-ink-3">
								<LoaderCircleIcon className="size-4 animate-spin" aria-hidden="true" />
								<CapLabel>Loading your sentences…</CapLabel>
							</div>
						) : drillError && !currentItem ? (
							<div className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-6">
								<p className="text-sm text-miss">{drillError}</p>
								<div>
									<button type="button" onClick={() => void loadDrill()} className="q-btn sec">
										<CapLabel>Try again</CapLabel>
									</button>
									<button type="button" onClick={() => void finishAlarm(true)} className="q-btn sec">
										<CapLabel>Stop alarm</CapLabel>
									</button>
								</div>
							</div>
						) : currentItem ? (
							<div className="flex flex-col gap-5 rounded-2xl border border-border bg-card p-6">
								<div className="flex items-start justify-between gap-3">
									<div className="min-w-0 flex-1">
										<p
											className="font-prose text-[22px] leading-snug text-foreground"
											data-testid="alarm-drill-sentence"
											lang={currentLanguage?.code ?? drill?.languageCode}
										>
											{currentItem.pieces.map((piece, index) => (
												<Fragment key={index}>
													{piece}
													{index < currentItem.gaps.length && (
														<span
															className={cn(
																"mx-0.5 inline-block min-w-16 border-b-2 px-1.5 text-center font-medium",
																feedback
																	? feedback.accepted
																		? "border-teal text-teal-2"
																		: "border-miss text-miss"
																	: "border-teal text-teal-2",
															)}
														>
															{feedback ? feedback.expected : answerText.trim() || "\u00a0"}
														</span>
													)}
												</Fragment>
											))}
										</p>
										<p className="mt-2.5 text-sm leading-relaxed text-ink-2">{currentItem.translation}</p>
										{(currentItem.form || currentItem.gloss) && (
											<p className="mt-1 text-xs text-ink-3">
												{currentItem.form ? `${currentItem.form} · ` : ""}
												{currentItem.gloss}
											</p>
										)}
										{baseFormShown && currentItem.lemma && (
											<p className="mt-2.5" data-testid="alarm-drill-base-form">
												<span className="q-pair">
													<s>base form</s>
													<span lang={currentLanguage?.code ?? drill?.languageCode}>{currentItem.lemma}</span>
												</span>
											</p>
										)}
									</div>
									<PlayButton
										text={currentItem.sentence}
										lang={currentLanguage ?? undefined}
										label="Listen to sentence"
										className="size-9 shrink-0 rounded-lg border border-border bg-well"
									/>
								</div>

								<form onSubmit={(event) => void handleSubmitAnswer(event)} className="flex flex-col gap-3">
									<div className="flex min-h-8 flex-wrap items-center justify-between gap-x-3 gap-y-1">
										<label htmlFor="wake-alarm-answer" className="whitespace-nowrap text-xs font-medium text-ink-3">
											Type the missing {currentItem.gaps.length > 1 ? "words" : "word"}
										</label>
										{currentItem.lemma && (
											<button
												type="button"
												onClick={() => {
													noteInteraction();
													setBaseFormShown(true);
													inputRef.current?.focus();
												}}
												disabled={submitting || baseFormShown || !!feedback}
												data-testid="alarm-drill-hint"
												className="q-btn ghost -mx-2.5 !h-8 shrink-0 !px-2.5 !text-xs"
											>
												<LightbulbIcon className="size-3.5 text-ink-3" strokeWidth={1.6} aria-hidden="true" />
												<CapLabel>
													{baseFormShown ? (
														"Base form shown"
													) : (
														<>
															Show base form <span className="text-ink-3">· counts as help</span>
														</>
													)}
												</CapLabel>
											</button>
										)}
									</div>
									<div className="flex flex-col gap-2.5 sm:flex-row">
										<input
											id="wake-alarm-answer"
											ref={inputRef}
											type="text"
											value={answerText}
											readOnly={submitting}
											autoComplete="off"
											autoCorrect="off"
											autoCapitalize="none"
											spellCheck={false}
											placeholder="Type your answer"
											data-testid="alarm-drill-input"
											onChange={(event) => {
												noteInteraction();
												setAnswerText(event.target.value);
											}}
											onKeyDown={(event) => {
												if (belongsToLayoutAccent(event.nativeEvent)) return;
												if (event.key === "Enter" && feedback) {
													event.preventDefault();
													if (!event.repeat) continueFromFeedback();
												}
											}}
											className="q-field min-h-11 flex-1 font-prose text-base text-foreground placeholder:text-ink-4"
										/>
										<button
											type="submit"
											disabled={submitting || (!feedback && !answerText.trim())}
											data-testid="alarm-drill-submit"
											className="q-btn primary !h-11 shrink-0 !px-5"
										>
											<CapLabel>{feedback ? "Next" : "Check"}</CapLabel>
										</button>
									</div>
								</form>

								{feedback && (
									<div
										role="status"
										data-testid="alarm-drill-feedback"
										className={cn(
											"@container rounded-xl px-4 py-3 text-sm",
											feedback.accepted ? "bg-teal-wash text-teal-2" : "bg-miss-soft text-foreground",
										)}
									>
										{feedback.verdict === "exact" && (
											<p className="font-medium">
												Right — <span className="font-prose">{feedback.expected}</span>
											</p>
										)}
										{feedback.verdict === "accents" && (
											<p className="font-medium">
												Counts — watch the accents: <span className="font-prose">{feedback.expected}</span>
											</p>
										)}
										{feedback.verdict === "wrong" &&
											(feedback.reason ? (
												<>
													<p>
														<span className="font-medium text-miss">Not quite.</span> This rep does not count yet.
													</p>
													<MissWhy
														reason={feedback.reason}
														given={feedback.reason.given ?? feedback.given}
														answer={feedback.reason.answer ?? feedback.expected}
														code={currentLanguage?.code ?? drill?.languageCode}
														className="mt-3"
													/>
												</>
											) : (
												<p>
													<span className="font-medium text-miss">Not quite.</span> Expected{" "}
													<strong className="font-prose font-semibold">{feedback.expected}</strong>. This rep does not
													count yet.
												</p>
											))}
									</div>
								)}

								{drillError && <p className="text-xs text-miss">{drillError}</p>}

								<DiacriticBar variant="keys" language={currentLanguage} />

								<button
									type="button"
									onMouseDown={(event) => event.preventDefault()}
									onClick={toggleVoice}
									title="Read each sentence aloud after you answer"
									data-testid="alarm-voice-toggle"
									className="q-hit inline-flex h-8 items-center gap-1.5 self-start text-xs font-medium text-ink-2 transition-colors hover:text-foreground"
								>
									{voiceOn ? (
										<Volume2Icon className="size-3.5 text-ink-3" strokeWidth={1.6} aria-hidden="true" />
									) : (
										<VolumeXIcon className="size-3.5 text-ink-3" strokeWidth={1.6} aria-hidden="true" />
									)}
									<CapLabel>
										Read answers aloud: <span className="text-ink-3">{voiceOn ? "on" : "off"}</span>
									</CapLabel>
								</button>
							</div>
						) : null}
					</div>
				)}

				{phase === "done" && (
					<div className="flex flex-col gap-6" data-testid="alarm-done-view">
						<div className="flex items-center gap-3">
							<CheckCircle2Icon className="size-7 shrink-0 text-teal" aria-hidden="true" />
							<h1 id="wake-alarm-title" className="text-2xl font-semibold text-foreground">
								{emergencyStopped ? "Alarm stopped" : "Good morning — alarm off"}
							</h1>
						</div>
						<p className="text-base leading-relaxed text-ink-2">
							{emergencyStopped
								? "Stopped via emergency override."
								: testMode
									? `You got ${correctCount} of ${attemptsCount} right in test mode. Real alarms also save to Review and today's minutes.`
									: `You got ${correctCount} of ${attemptsCount} right${drill ? ` in ${drill.languageName}` : ""}. Saved to your review deck and today's progress.`}
						</p>
						<div className="flex flex-wrap items-center gap-3 pt-1">
							<button
								type="button"
								data-testid="alarm-go-today"
								onClick={() => {
									onDismiss();
									router.push("/");
								}}
								className="q-btn primary !h-11 !px-5"
							>
								<CapLabel>Go to Today</CapLabel>
							</button>
							<button
								type="button"
								data-testid="alarm-close-done"
								onClick={onDismiss}
								className="q-btn sec !h-11 !px-5"
							>
								<CapLabel>Stay here</CapLabel>
							</button>
						</div>
					</div>
				)}
			</main>

			<footer className="mx-auto flex w-full max-w-[640px] items-center justify-between gap-4 px-6 pb-6">
				{phase !== "done" ? (
					<div className="flex w-full flex-col gap-2">
						<button
							type="button"
							data-testid="alarm-emergency-hold"
							onPointerDown={startEmergencyHold}
							onPointerUp={stopEmergencyHold}
							onPointerLeave={stopEmergencyHold}
							onPointerCancel={stopEmergencyHold}
							onBlur={stopEmergencyHold}
							onKeyDown={(event) => {
								if (event.key === " " || event.key === "Enter") {
									event.preventDefault();
									startEmergencyHold();
								}
							}}
							onKeyUp={(event) => {
								if (event.key === " " || event.key === "Enter") {
									stopEmergencyHold();
								}
							}}
							className="relative flex min-h-11 w-full select-none items-center justify-center gap-2 overflow-hidden rounded-xl border border-border bg-card px-4 py-2 text-xs font-medium text-ink-3 transition-colors hover:text-foreground"
						>
							<span
								aria-hidden="true"
								className="pointer-events-none absolute inset-0 origin-left bg-well-2"
								style={{ transform: `scaleX(${holdProgress})` }}
							/>
							<ShieldAlertIcon className="relative size-3.5 shrink-0" aria-hidden="true" />
							<CapLabel className="relative">
								{holdProgress > 0
									? `Keep holding to stop (${Math.max(1, Math.ceil((1 - holdProgress) * emergencyHoldSeconds))} s)`
									: `Emergency stop — hold for ${emergencyHoldSeconds} seconds`}
							</CapLabel>
						</button>
					</div>
				) : (
					<div />
				)}
			</footer>
		</div>
	);
}
