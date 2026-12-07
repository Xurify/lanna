"use client";

/**
 * Speak (2026-10-28) — the output strand's screen. A scene
 * from what Slovak is for (src/core/speak.ts), said out loud: the tutor's
 * line arrives as audio and text (meaning on demand), the learner holds
 * the mic and says theirs (the clip is transcribed and sent as the line;
 * typing is always there too), and a slip in a case, verb or aspect
 * ending comes back as a prompt chip to repair, never a silent recast.
 * "Koniec" (or the tutor's goodbye) ends the scene with a summary: at
 * most three corrections, two phrases to keep, the slips' words into the
 * review deck.
 *
 * Full screen like a lesson. Keys: Space holds the mic (press to start,
 * press to send), Enter sends a typed line, M shows the meaning, R
 * replays the tutor, Escape leaves.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
	CheckIcon,
	KeyboardIcon,
	LoaderCircleIcon,
	MicIcon,
	RepeatIcon,
	SendIcon,
	SquareIcon,
	Volume2Icon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { IconSwap } from "@/components/ui/icon-swap";
import { useActiveTime } from "@/components/use-active-time";
import { SpeedToggle, speak, stopSpeaking, useActiveLanguage, useVoicing } from "@/components/speech";
import { sfx } from "@/components/lesson/sound";
import {
	ACTIVE_TIME_HOW,
	COLUMN,
	endEnterBlocked,
	EnterHint,
	PracticeTime,
	PRIMARY,
	SECONDARY,
	SentenceRow,
	SentenceRows,
	Stat,
	Stats,
	TaskEnd,
	TaskFrame,
	TaskTop,
	Centered,
} from "@/components/task-frame";
import { Recorder, micSupported, scoreClip, transcribeClip } from "@/components/speak/recorder";
import { readOrigin } from "@/components/origin";
import { PronChip, PronWorkOn } from "@/components/speak/pron";
import { SceneBoard } from "@/components/speak/scene-board";
import { InkThinking, VoiceArcs } from "@/components/speak/speak-motion";
import { SettingsLink } from "@/components/settings/settings-link";
import {
	PRON_CLEAR,
	PRON_GOOD,
	praiseFor,
	pronLabel,
	SLIP_LABEL,
	SPEAK_CLEAR_XP,
	SPEAK_REPAIR_XP,
	SPEAK_TURNS,
	speakCounts,
	type PronEngine,
	type PronReport,
	type PronScore,
	type SpeakSceneEntry,
	type SpeakSession,
	type SpeakTurn,
} from "@/src/core";
import { QIcon } from "@/components/quiet/icon";
import { SourcesNote } from "@/components/sources/sources-note";
import { CapLabel } from "@/components/ui/cap-label";
import { useServerValue } from "@/components/use-server-value";

type SttEngine = "elevenlabs" | "deepgram" | "groq";

export interface SpeakState {
	scenes: SpeakSceneEntry[];
	canSpeak: boolean;
	stt: SttEngine | null;
	pron: PronEngine | null;
	unfinished: { id: string; scene: string; sceneTitle: string; turns: number } | null;
	recent: Array<{
		id: string;
		scene: string;
		sceneTitle: string;
		startedAt: string;
		turns: number;
		corrections: number;
		xp?: number;
	}>;
}

interface Outcome {
	session: SpeakSession;
	xp: number;
	queued: string[];
	summary: { todayXp: number; dailyGoal: number; streak: { days: number } };
	report: PronReport;
}

type Phase = "pick" | "starting" | "scene" | "ending" | "done";

export function SpeakPlayer({
	initialState,
	sceneId = null,
	typed = false,
	sceneLang = { id: "slovak", tag: "sk-SK" },
}: {
	initialState: SpeakState | null;
	sceneId?: string | null;
	typed?: boolean;
	sceneLang?: { id: string; tag: string };
}) {
	const lang = useActiveLanguage();
	const router = useRouter();
	const [state, setState] = useServerValue<SpeakState | null>(initialState);
	const [phase, setPhase] = useState<Phase>("pick");
	const [session, setSession] = useState<SpeakSession | null>(null);
	const [error, setError] = useState<string | null>(null);
	const [outcome, setOutcome] = useState<Outcome | null>(null);
	const [practiceMs, setPracticeMs] = useState<number | null>(null);
	// Browser globals are read after mount so server and client agree.
	const [micOk, setMicOk] = useState(false);
	useEffect(() => setMicOk(micSupported()), []);
	const [draft, setDraft] = useState("");
	const [sending, setSending] = useState(false);
	const [listening, setListening] = useState(false);
	// Press-and-hold on touch (2026-11-01): "down" while a finger holds the mic;
	// "up" when it let go before the mic was live. A mouse or a key never sets it.
	const holdRef = useRef<"idle" | "down" | "up">("idle");
	const touchPressRef = useRef(false);
	const [hearing, setHearing] = useState(false);
	// True while the captured line is sent (the tutor answers): drives "Heard" for screen readers.
	const [heard, setHeard] = useState(false);
	const [level, setLevel] = useState(0);
	const [meaning, setMeaning] = useState(false);
	const [typing, setTyping] = useState(typed);
	const [endingSoon, setEndingSoon] = useState(false);
	const startedAt = useRef(Date.now());
	// Only the scene itself is practice (not picking one or the summary
	// after): the gaps between actions, each capped (`ms` stays the wall-clock).
	const activeTime = useActiveTime("speak", "interactive", { start: false });
	const recorder = useRef<Recorder | null>(null);
	const endTimer = useRef<number | null>(null);
	const listRef = useRef<HTMLDivElement>(null);
	const inputRef = useRef<HTMLTextAreaElement>(null);
	const autoStarted = useRef(false);

	const load = useCallback(async () => {
		try {
			const res = await fetch("/api/speak");
			if (!res.ok) throw new Error(`HTTP ${res.status}`);
			setState((await res.json()) as SpeakState);
		} catch (err) {
			setError(err instanceof Error ? err.message : String(err));
		}
	}, []);

	useEffect(() => {
		if (!initialState) void load();
	}, [initialState, load]);

	const post = async <T,>(body: Record<string, unknown> | FormData): Promise<T> => {
		const res = await fetch(
			"/api/speak",
			body instanceof FormData
				? { method: "POST", body }
				: { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) },
		);
		const data = (await res.json().catch(() => ({}))) as T & { message?: string };
		if (!res.ok) throw new Error(data.message ?? `HTTP ${res.status}`);
		return data;
	};

	const start = useCallback(
		async (scene: string) => {
			setError(null);
			setEndingSoon(false);
			setPhase("starting");
			setMeaning(false);
			try {
				const s = await post<SpeakSession>({ action: "start", scene });
				setSession(s);
				startedAt.current = Date.now();
				activeTime.restart();
				setPhase("scene");
				const first = s.turns[0];
				if (first) void speak(first.text).catch(() => {});
			} catch (err) {
				setError(err instanceof Error ? err.message : String(err));
				setPhase("pick");
			}
		},
		[activeTime],
	);

	const resume = useCallback(
		async (id: string) => {
			// The unfinished scene's record comes back through "turn" only; a
			// resume re-reads it via the state's id by starting nothing new.
			setError(null);
			setEndingSoon(false);
			try {
				const res = await fetch(`/api/speak?id=${encodeURIComponent(id)}`);
				if (!res.ok) throw new Error(`HTTP ${res.status}`);
				const data = (await res.json()) as SpeakState & { session?: SpeakSession };
				if (!data.session) throw new Error("That scene is gone.");
				setSession(data.session);
				startedAt.current = Date.now();
				activeTime.restart();
				setPhase("scene");
			} catch (err) {
				setError(err instanceof Error ? err.message : String(err));
			}
		},
		[activeTime],
	);

	// ?scene=… opens the scene at once (the daily plan's link).
	useEffect(() => {
		if (sceneId && state && !autoStarted.current && phase === "pick" && state.canSpeak) {
			autoStarted.current = true;
			void start(sceneId);
		}
	}, [sceneId, state, phase, start]);

	const finish = useCallback(async () => {
		if (!session || phase !== "scene") return;
		if (endTimer.current !== null) {
			window.clearTimeout(endTimer.current);
			endTimer.current = null;
		}
		setEndingSoon(false);
		recorder.current?.cancel();
		setListening(false);
		setPhase("ending");
		sfx.done();
		const activeMs = activeTime.finish();
		try {
			const o = await post<Outcome>({
				action: "end",
				id: session.id,
				ms: Date.now() - startedAt.current,
				activeMs,
				tz: new Date().getTimezoneOffset(),
			});
			setPracticeMs(activeMs);
			setOutcome(o);
			setSession(o.session);
			setPhase("done");
		} catch (err) {
			setError(err instanceof Error ? err.message : String(err));
			setPhase("scene");
			// The scene goes on: count it again.
			activeTime.restart();
		}
	}, [session, phase, activeTime]);

	const send = useCallback(
		async (text: string, via: "voice" | "typed", clip?: { wav: Blob; ms: number; pron?: PronScore | null }) => {
			if (!session || sending || endingSoon || !text.trim()) return;
			setSending(true);
			setDraft("");
			setMeaning(false);
			// The learner's line shows at once; the tutor's follows.
			const mine: SpeakTurn = {
				role: "learner",
				text: text.trim(),
				via,
				at: new Date().toISOString(),
				...(clip?.pron ? { pron: clip.pron } : {}),
			};
			setSession({ ...session, turns: [...session.turns, mine] });
			try {
				const form = new FormData();
				form.set("action", "turn");
				form.set("id", session.id);
				form.set("text", text.trim());
				form.set("via", via);
				if (clip) {
					form.set("ms", String(clip.ms));
					form.set("audio", clip.wav, "line.wav");
					if (clip.pron) form.set("pron", JSON.stringify(clip.pron));
				}
				const out = await post<{ session: SpeakSession; reply: SpeakTurn; end: boolean }>(form);
				setSession(out.session);
				if (out.reply.repaired) sfx.right(2);
				else if (out.reply.prompt) sfx.wrong();
				const spoken = speak(out.reply.text).catch(() => {});
				if (out.end) {
					setEndingSoon(true);
					void Promise.race([spoken, new Promise<void>((resolve) => setTimeout(resolve, 8000))]).then(() => {
						endTimer.current = window.setTimeout(() => void finishRef.current(), 400);
					});
				}
			} catch (err) {
				setError(err instanceof Error ? err.message : String(err));
				setSession(session);
				setDraft(text);
			} finally {
				setSending(false);
			}
		},
		[session, sending, endingSoon],
	);
	const finishRef = useRef(finish);
	finishRef.current = finish;

	const toggleMic = useCallback(async () => {
		if (!state?.stt || sending || hearing || endingSoon || phase !== "scene") return;
		if (listening) {
			const rec = recorder.current;
			if (!rec) return;
			setListening(false);
			setHearing(true);
			try {
				const clip = await rec.stop();
				recorder.current = null;
				if (clip.ms < 300 || clip.spokeAt === null) {
					setError("Nothing heard. Say your line while the mic is on.");
					return;
				}
				const text = await transcribeClip(clip.wav);
				if (!text) {
					setError("Nothing heard. Say it once more, a little louder.");
					return;
				}
				setHeard(true);
				let pron: PronScore | null = null;
				if (state?.pron === "azure") pron = await scoreClip(clip.wav, text, text).catch(() => null);
				await send(text, "voice", { wav: clip.wav, ms: clip.ms, pron });
			} catch (err) {
				setError(err instanceof Error ? err.message : String(err));
			} finally {
				setHearing(false);
				setHeard(false);
				setLevel(0);
			}
			return;
		}
		stopSpeaking();
		setError(null);
		const rec = new Recorder();
		recorder.current = rec;
		try {
			await rec.start({ onLevel: setLevel, maxMs: 30_000, onAutoStop: () => void toggleRef.current() });
			setListening(true);
		} catch {
			recorder.current = null;
			setError("The microphone was not allowed. Type your line, or allow the mic and try again.");
		}
	}, [state, sending, hearing, endingSoon, phase, listening, send]);
	const toggleRef = useRef(toggleMic);
	toggleRef.current = toggleMic;
	const onMicDown = (e: React.PointerEvent<HTMLButtonElement>) => {
		touchPressRef.current = e.pointerType !== "mouse";
		if (e.pointerType === "mouse") return;
		e.preventDefault();
		holdRef.current = "down";
		try {
			e.currentTarget.setPointerCapture(e.pointerId);
		} catch {}
		if (!listening) void toggleMic();
	};
	const onMicUp = (e: React.PointerEvent<HTMLButtonElement>) => {
		if (e.pointerType === "mouse" || holdRef.current !== "down") return;
		if (listening) {
			holdRef.current = "idle";
			void toggleMic();
		} else {
			holdRef.current = "up";
		}
	};
	const onMicClick = (e: React.MouseEvent<HTMLButtonElement>) => {
		if (touchPressRef.current && e.detail !== 0) {
			touchPressRef.current = false;
			return;
		}
		void toggleMic();
	};
	useEffect(() => {
		if (listening && holdRef.current === "up") {
			holdRef.current = "idle";
			void toggleRef.current();
		}
	}, [listening]);

	useEffect(() => {
		const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
		listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: reduced ? "auto" : "smooth" });
	}, [session?.turns.length, sending]);

	useEffect(
		() => () => {
			if (endTimer.current !== null) window.clearTimeout(endTimer.current);
			stopSpeaking();
			recorder.current?.cancel();
		},
		[],
	);

	// Keys.
	useEffect(() => {
		const onKey = (event: KeyboardEvent) => {
			const inField = event.target instanceof HTMLTextAreaElement || event.target instanceof HTMLInputElement;
			if (event.key === "Escape") {
				if (listening) {
					recorder.current?.cancel();
					recorder.current = null;
					setListening(false);
					setLevel(0);
					return;
				}
				if (inField) {
					event.preventDefault();
					if (event.target instanceof HTMLElement) event.target.blur();
					return;
				}
				if (phase === "scene" && session && speakCounts(session.turns).learner === 0)
					void post({ action: "drop", id: session.id }).catch(() => undefined);
				router.push(readOrigin());
				return;
			}
			if (phase === "done" && event.key === "Enter" && !endEnterBlocked(event)) {
				event.preventDefault();
				router.push("/");
				return;
			}
			if (phase !== "scene" || inField) return;
			if (event.key === " " && !endingSoon) {
				event.preventDefault();
				void toggleMic();
			} else if (event.key === "m" || event.key === "M") setMeaning((value) => !value);
			else if (event.key === "r" || event.key === "R") {
				const last = [...(session?.turns ?? [])].reverse().find((turn) => turn.role === "tutor");
				if (last) void speak(last.text).catch(() => {});
			} else if ((event.key === "t" || event.key === "T") && !endingSoon) {
				setTyping(true);
				setTimeout(() => inputRef.current?.focus(), 0);
			}
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, [phase, listening, endingSoon, session, router, toggleMic]);

	if (phase === "pick") {
		return (
			<SceneBoard
				state={state}
				lang={sceneLang}
				error={error}
				sceneId={sceneId}
				typed={typed}
				onPick={(id, byKeyboard) => {
					setTyping(byKeyboard);
					void start(id);
				}}
				onResume={(id) => void resume(id)}
				onRetry={() => void load()}
			/>
		);
	}

	if (phase === "starting" || !session) {
		return (
			<TaskFrame>
				<Centered testId="speak-loading">
					<p className="flex items-center justify-center gap-3 font-ui text-sm text-muted-foreground">
						<LoaderCircleIcon className="size-5 animate-spin" />
						The tutor is getting into character…
					</p>
				</Centered>
			</TaskFrame>
		);
	}

	if (phase === "done" && outcome) {
		return (
			<TaskFrame>
				<EndScreen outcome={outcome} practiceMs={practiceMs} onAgain={() => router.push("/speak/tutor")} />
			</TaskFrame>
		);
	}

	const counts = speakCounts(session.turns);
	const lastTutor = [...session.turns].reverse().find((t) => t.role === "tutor");
	const scene = state?.scenes.find((s) => s.id === session.scene);
	const canMic = !!state?.stt && micOk;

	return (
		<TaskFrame strip={false}>
			<TaskTop
				progress={Math.min(1, counts.learner / SPEAK_TURNS)}
				label={`${counts.learner} of ${SPEAK_TURNS} lines said`}
				count={`${Math.min(counts.learner + 1, SPEAK_TURNS)}/${SPEAK_TURNS}`}
				ink="bg-teal"
				onLeave={() => {
					recorder.current?.cancel();
					if (counts.learner === 0) void post({ action: "drop", id: session.id }).catch(() => undefined);
					router.push(readOrigin());
				}}
			/>

			<div ref={listRef} className="flex flex-1 flex-col overflow-y-auto pb-6 pt-4">
				<div className={cn(COLUMN, "flex flex-col gap-4")}>
					<div className="flex flex-wrap items-baseline justify-between gap-2">
						<div>
							<p className="font-ui text-sm font-[600] text-muted-foreground">
								Speak · {scene?.blurb ?? session.sceneTitle}
							</p>
							<h2 className="font-prose text-2xl font-semibold text-foreground" lang={lang?.code}>
								{session.sceneTitle}
							</h2>
						</div>
						{scene && <p className="max-w-sm font-prose text-sm text-muted-foreground">{scene.task}</p>}
					</div>

					<ol className="flex flex-col gap-3" data-testid="speak-turns" aria-live="polite">
						{session.turns.map((t, i) => (
							<li
								key={`${t.at}-${i}`}
								className={cn("speak-in flex", t.role === "learner" ? "justify-end" : "justify-start")}
							>
								{t.role === "tutor" ? (
									<TutorBubble
										turn={t}
										last={t === lastTutor}
										meaning={meaning && t === lastTutor}
										onMeaning={() => setMeaning((v) => !v)}
									/>
								) : (
									<LearnerBubble turn={t} />
								)}
							</li>
						))}
						{sending && (
							<li className="speak-in flex justify-start" data-testid="speak-thinking">
								<span className="inline-flex items-center gap-2.5 rounded-lg rounded-bl-md bg-well px-4 py-3 font-ui text-sm text-ink-3">
									<InkThinking className="text-teal-2" />
									The tutor is answering
								</span>
							</li>
						)}
					</ol>
					{error && (
						<p
							className="rounded-xl bg-miss-soft px-4 py-2 font-ui text-sm text-miss"
							data-testid="speak-error"
							role="alert"
						>
							{error}
						</p>
					)}
				</div>
			</div>

			{/* The bottom bar: the mic (or the keyboard), what it hears, Koniec. */}
			<div className={cn("border-t border-border", listening && "bg-teal-wash")}>
				<p role="status" aria-live="polite" className="sr-only">
					{listening ? "Listening" : heard ? "Heard" : hearing ? "Hearing you" : ""}
				</p>
				<div className={cn(COLUMN, "flex min-h-24 flex-col gap-3 py-4")}>
					{endingSoon ? (
						<div className="flex flex-wrap items-center justify-between gap-3 py-2" data-testid="speak-wrapping-up">
							<p className="flex items-center gap-2 font-ui text-sm font-[600] text-foreground">
								<LoaderCircleIcon className="size-4 animate-spin text-teal" aria-hidden="true" />
								<CapLabel>Scene wrapping up…</CapLabel>
							</p>
							<button
								type="button"
								onClick={() => {
									stopSpeaking();
									void finish();
								}}
								className={PRIMARY}
								data-testid="speak-see-summary"
							>
								See summary now
							</button>
						</div>
					) : typing || !canMic ? (
						<form
							className="flex items-end gap-2"
							onSubmit={(event) => {
								event.preventDefault();
								void send(draft, "typed");
							}}
						>
							<textarea
								ref={inputRef}
								value={draft}
								onChange={(event) => setDraft(event.target.value)}
								onKeyDown={(event) => {
									if (event.key === "Enter" && !event.shiftKey) {
										event.preventDefault();
										void send(draft, "typed");
									}
								}}
								rows={1}
								lang={lang?.code}
								placeholder="Your line…"
								disabled={sending || endingSoon || phase !== "scene"}
								className="min-h-12 flex-1 resize-none rounded-lg bg-card px-4 py-3 font-prose text-lg text-foreground shadow-[inset_0_0_0_1.5px_var(--q-line-2)] outline-none placeholder:text-ink-3 focus:shadow-[inset_0_0_0_2px_var(--q-teal)] dark:bg-background"
								data-testid="speak-input"
							/>
							<button
								type="submit"
								disabled={sending || endingSoon || !draft.trim()}
								className={cn(PRIMARY, "h-12 px-4")}
								aria-label="Send"
								data-testid="speak-send"
							>
								<SendIcon className="size-5" />
							</button>
							{canMic && (
								<button
									type="button"
									disabled={endingSoon}
									onClick={() => setTyping(false)}
									className={cn(SECONDARY, "h-12 px-3")}
									aria-label="Use the microphone"
									title="Use the microphone"
								>
									<MicIcon className="size-5" />
								</button>
							)}
						</form>
					) : (
						<div className="flex items-center gap-4">
							<button
								type="button"
								onClick={onMicClick}
								disabled={sending || hearing || endingSoon}
								aria-pressed={listening}
								aria-label={listening ? "Stop and send" : "Say your line"}
								className={cn(
									"lanna-press relative flex size-16 shrink-0 touch-none select-none items-center justify-center rounded-full text-sun-ink transition-colors disabled:opacity-60 [-webkit-touch-callout:none]",
									listening ? "bg-miss" : "bg-teal hover:bg-teal-2",
								)}
								data-testid="speak-mic"
								onPointerDown={onMicDown}
								onPointerUp={onMicUp}
								onPointerCancel={onMicUp}
								onLostPointerCapture={onMicUp}
								onContextMenu={(event) => event.preventDefault()}
							>
								{listening && (
									<span
										className="absolute inset-0 rounded-full bg-miss/40 motion-reduce:hidden"
										style={{ transform: `scale(${1 + level * 0.6})` }}
										aria-hidden="true"
									/>
								)}
								<IconSwap
									activeKey={hearing ? "hearing" : listening ? "listening" : "idle"}
									className="relative"
									icons={[
										{ key: "idle", icon: <MicIcon className="size-7" /> },
										{ key: "listening", icon: <SquareIcon className="size-6 fill-current" /> },
										{ key: "hearing", icon: <LoaderCircleIcon className="size-7 animate-spin" /> },
									]}
								/>
							</button>
							<div className="min-w-0 flex-1">
								{listening ? (
									<Meter level={level} />
								) : (
									<p className="font-ui text-sm font-[600] text-foreground" data-testid="speak-hint">
										{hearing ? (
											"Hearing you…"
										) : sending ? (
											"The tutor is answering…"
										) : (
											<>
												<span className="pointer-coarse:hidden">
													{counts.learner === 0
														? "Press the mic (or Space), say your line, press again."
														: "Your turn. Mic or Space."}
												</span>
												<span className="hidden pointer-coarse:inline">
													{counts.learner === 0 ? "Hold the mic, say your line, let go." : "Your turn. Hold the mic."}
												</span>
											</>
										)}
									</p>
								)}
								<p className="mt-0.5 font-prose text-xs text-muted-foreground pointer-coarse:hidden">
									{listening
										? "Press again (or Space) when you have said it · Escape throws it away"
										: "M shows the meaning · R replays · T types a line"}
								</p>
							</div>
							<button
								type="button"
								disabled={endingSoon}
								onClick={() => setTyping(true)}
								className="rounded-md p-2 pointer-coarse:p-3 text-ink-3 hover:bg-well hover:text-foreground disabled:opacity-50"
								aria-label="Type instead"
								title="Type instead (T)"
							>
								<KeyboardIcon className="size-5" />
							</button>
						</div>
					)}
					<div className="flex flex-wrap items-center justify-between gap-3">
						<div className="flex flex-wrap items-center gap-x-4 gap-y-1">
							<span className="flex items-center gap-2 font-ui text-xs text-muted-foreground">
								<SpeedToggle /> tutor speed
							</span>
							{!state?.stt && (
								<p className="font-ui text-xs text-muted-foreground">
									Voice needs an ElevenLabs, Groq or Deepgram key —{" "}
									<SettingsLink keys className="underline hover:text-foreground">
										Settings → API keys
									</SettingsLink>
									. Typing works meanwhile.
								</p>
							)}
						</div>
						<button
							type="button"
							onClick={() => void finish()}
							disabled={counts.learner === 0 || sending || phase !== "scene"}
							className={cn(SECONDARY, "h-11 px-4 text-sm")}
							data-testid="speak-end"
						>
							Koniec · get my corrections
						</button>
					</div>
				</div>
			</div>
			{phase === "ending" && (
				<div
					className="absolute inset-0 z-10 flex items-center justify-center bg-background"
					data-testid="speak-ending"
				>
					<p className="flex items-center gap-3 font-ui text-sm text-muted-foreground">
						<LoaderCircleIcon className="size-5 animate-spin" />
						Looking back over what you said…
					</p>
				</div>
			)}
		</TaskFrame>
	);
}

function Meter({ level }: { level: number }) {
	const cells = 24;
	const lit = Math.round(level * cells);
	return (
		<div className="flex h-6 items-center gap-0.5" aria-label="Microphone level" data-testid="speak-meter">
			{Array.from({ length: cells }, (_, index) => {
				const ratio = index < lit ? 0.3 + 0.7 * Math.min(1, (index + 1) / cells + 0.3) : 0.3;
				return (
					<span
						key={index}
						className={cn(
							"h-5 w-1.5 origin-center rounded-sm transition-transform duration-75",
							index < lit ? "bg-teal" : "bg-accent",
						)}
						style={{ transform: `scaleY(${ratio})` }}
					/>
				);
			})}
		</div>
	);
}

function TutorBubble({
	turn,
	last,
	meaning,
	onMeaning,
}: {
	turn: SpeakTurn;
	last: boolean;
	meaning: boolean;
	onMeaning: () => void;
}) {
	const lang = useActiveLanguage();
	const voicing = useVoicing() === turn.text;
	return (
		<div className="max-w-[85%]">
			{turn.prompt && (
				<div
					className="mb-1.5 inline-flex max-w-full flex-wrap items-baseline gap-x-2 rounded-xl border border-teal-line bg-teal-wash px-3 py-1.5 font-prose text-base"
					data-testid="speak-prompt"
				>
					<span className="font-ui text-xs font-[600] text-foreground">Fix the {SLIP_LABEL[turn.prompt.kind]}</span>
					<span className="text-muted-foreground line-through decoration-2" lang={lang?.code}>
						{turn.prompt.yours}
					</span>
					<span className="font-[600] text-foreground" lang={lang?.code}>
						{turn.prompt.hint}
					</span>
				</div>
			)}
			{turn.repaired && (
				<p
					className="mb-1.5 inline-flex items-center gap-1.5 rounded-xl bg-teal-wash px-3 py-1 font-ui text-sm font-[600] text-teal-2"
					data-testid="speak-repaired"
				>
					<CheckIcon className="size-4" strokeWidth={3} />
					Repaired, in the tutor&apos;s judgment · +{SPEAK_REPAIR_XP} XP
				</p>
			)}
			<div
				className={cn(
					"rounded-lg rounded-bl-md bg-well px-4 py-3",
					last && "lanna-rise shadow-[0_0_0_1.5px_var(--q-teal)]",
				)}
				data-voicing={voicing || undefined}
			>
				<div className="flex items-start gap-2">
					<button
						type="button"
						onClick={() => void speak(turn.text).catch(() => {})}
						aria-label={voicing ? "Playing" : "Play"}
						className="mt-1 flex size-8 shrink-0 items-center justify-center rounded-full bg-teal-wash text-teal-2 hover:bg-well-2"
					>
						<IconSwap
							activeKey={voicing ? "playing" : "idle"}
							icons={[
								{ key: "idle", icon: <Volume2Icon className="size-4" strokeWidth={1.6} /> },
								{ key: "playing", icon: <VoiceArcs active className="h-4 w-4" /> },
							]}
						/>
					</button>
					<p className={cn("font-prose text-foreground", last ? "text-2xl leading-snug" : "text-lg")} lang={lang?.code}>
						{turn.text}
					</p>
				</div>
				{turn.en && (
					<div className="mt-1.5 pl-10">
						{meaning ? (
							<p className="font-prose text-base text-muted-foreground" data-testid="speak-meaning">
								{turn.en}
							</p>
						) : last ? (
							<button
								type="button"
								onClick={onMeaning}
								className="font-ui text-xs font-[600] text-muted-foreground hover:text-foreground"
							>
								Show the meaning (M)
							</button>
						) : null}
					</div>
				)}
			</div>
		</div>
	);
}

function LearnerBubble({ turn }: { turn: SpeakTurn }) {
	const lang = useActiveLanguage();
	return (
		<div className="max-w-[85%] rounded-lg rounded-br-md bg-teal-wash px-4 py-3">
			<p className="font-prose text-lg text-foreground" lang={lang?.code}>
				{turn.text}
			</p>
			<p className="mt-0.5 flex items-center gap-2 font-ui text-xs text-muted-foreground">
				<span>{turn.via === "voice" ? "heard" : "typed"}</span>
				{turn.pron && <PronChip score={turn.pron} />}
			</p>
		</div>
	);
}

function EndScreen({
	outcome,
	practiceMs,
	onAgain,
}: {
	outcome: Outcome;
	practiceMs: number | null;
	onAgain: () => void;
}) {
	const lang = useActiveLanguage();
	const s = outcome.session;
	const counts = speakCounts(s.turns);
	const sum = s.summary;
	// Praise only a scene that earned it: a readable summary with nothing to
	// fix and every prompt repaired. Otherwise the heading just counts lines.
	const earned = !!sum && !sum.unreadable && sum.corrections.length === 0 && counts.repaired >= counts.prompts;
	const praise = earned ? praiseFor(lang?.code, counts.learner) : null;
	return (
		<TaskEnd
			testId="speak-end"
			hint={<EnterHint>for Today</EnterHint>}
			actions={
				<>
					<button type="button" onClick={onAgain} className={SECONDARY} data-testid="speak-again">
						<RepeatIcon className="size-4" />
						Another scene
					</button>
					<Link href="/" className={PRIMARY} data-testid="speak-today">
						Today
					</Link>
				</>
			}
		>
			<p className="q-date flex items-center gap-1.5">
				<QIcon name="speak" className="text-teal" />
				Speak · {s.sceneTitle} · done
			</p>
			<h1 className="q-hello">
				{praise && <span lang={praise.lang}>{praise.text} </span>}
				{counts.learner} {counts.learner === 1 ? "line" : "lines"} said
			</h1>
			<PracticeTime ms={practiceMs} how={ACTIVE_TIME_HOW} />
			<Stats className="mt-7 max-w-none">
				<Stat label="XP" value={`+${outcome.xp}`} ink="text-teal-2" />
				<Stat
					label="Repaired (tutor's call)"
					value={`${counts.repaired} of ${counts.prompts}`}
					ink={counts.prompts > 0 && counts.repaired >= counts.prompts ? "text-teal-2" : undefined}
				/>
				{s.pron && (
					<Stat
						label="Pronunciation"
						value={`${s.pron.average} · ${pronLabel(s.pron.average)}`}
						ink={
							s.pron.average >= PRON_GOOD ? "text-teal-2" : s.pron.average >= PRON_CLEAR ? "text-teal-2" : "text-miss"
						}
					/>
				)}
				<Stat
					label="Added to Review"
					value={
						outcome.queued.length
							? `${outcome.queued.length} ${outcome.queued.length === 1 ? "word" : "words"}`
							: "None"
					}
				/>
			</Stats>
			{s.pron && (
				<p className="mt-2 font-prose text-sm text-ink-3" data-testid="speak-pron">
					{s.pron.clear} of {s.pron.lines} spoken {s.pron.lines === 1 ? "line" : "lines"} said clearly (+
					{SPEAK_CLEAR_XP} XP each){s.pron.engine === "azure" ? ", scored sound by sound" : ""}.
				</p>
			)}
			<PronWorkOn report={outcome.report} />
			{sum?.note && <p className="mt-6 font-prose text-base text-foreground">{sum.note}</p>}
			{sum && sum.corrections.length > 0 ? (
				<div className="mt-8">
					<h2 className="q-sh">Worth fixing, in the tutor&apos;s judgment</h2>
					<SentenceRows className="mt-2" data-testid="speak-corrections">
						{sum.corrections.map((c, i) => (
							<SentenceRow
								key={i}
								sentence={c.right}
								lang={lang?.code}
								translation={c.rule}
								onPlay={() => void speak(c.right).catch(() => {})}
								note={
									<>
										<span>{SLIP_LABEL[c.kind]}</span>
										<span>
											You said{" "}
											<s className="text-ink-2 decoration-2" lang={lang?.code}>
												{c.yours}
											</s>
										</span>
									</>
								}
							/>
						))}
					</SentenceRows>
					{outcome.queued.length > 0 && (
						<p className="mt-2 font-prose text-sm text-ink-3">The words behind them are in Review now.</p>
					)}
				</div>
			) : (
				sum &&
				(sum.unreadable ? (
					<p
						className="mt-6 rounded-xl bg-well px-4 py-3 font-ui text-sm font-[600] text-ink-3"
						data-testid="speak-unreadable"
					>
						The summary could not be read, so no fixes are listed.
					</p>
				) : (
					<p
						className="mt-6 rounded-xl bg-teal-wash px-4 py-3 font-ui text-sm font-[600] text-teal-2"
						data-testid="speak-clean"
					>
						Nothing to fix this time.
					</p>
				))
			)}
			{sum && sum.keep.length > 0 && (
				<div className="mt-8">
					<h2 className="q-sh">Worth keeping</h2>
					<ul className="mt-2 flex flex-wrap gap-2">
						{sum.keep.map((k) => (
							<li
								key={k}
								className="flex items-center gap-2 rounded-md bg-well px-2.5 py-1 font-prose text-base"
								lang={lang?.code}
							>
								<span>{k}</span>
								<button
									type="button"
									onClick={() => void speak(k).catch(() => {})}
									aria-label={`Play: ${k}`}
									className="flex size-6 items-center justify-center rounded-full text-ink-3 hover:bg-well-2 hover:text-ink-2 pointer-coarse:size-11"
								>
									<Volume2Icon className="size-3.5" />
								</button>
							</li>
						))}
					</ul>
				</div>
			)}
			<SourcesNote feature="speak" className="mt-14" />
		</TaskEnd>
	);
}
