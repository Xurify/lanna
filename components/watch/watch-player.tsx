"use client";

/**
 * Watch (2026-10-28) — the Watch task's screen. Paste a
 * YouTube link; the app fetches the Slovak captions, cuts them into
 * lines, translates and glosses them once (src/server/watch.ts), then:
 *
 *   - the pre-watch pass: how much of the video you know, in the same
 *     terms as the Listen task (93% is where listening works on its own),
 *     and the unknown words worth meeting first, each with its gloss,
 *     how often it comes up and its sound;
 *   - the video in YouTube's own player (nothing downloaded) with both
 *     subtitles under it, every Slovak word tappable for its meaning and
 *     form;
 *   - line by line (the default, built for "I catch the words but can't
 *     assemble the meaning fast enough"): each line plays with the text
 *     hidden and the video pauses at its end; replay (R), slow it down
 *     (S), show the Slovak (T), show the meaning (M), then "Got it"
 *     (Enter) or "Not yet" (N). What was got on the first unaided listen
 *     is the listening-speed signal the milestone page reads;
 *   - straight through: both subtitles live, the transcript below, click
 *     a line to jump;
 *   - the comprehension check at your level, then the end screen: XP,
 *     lines got first time, words a minute, the words now in your deck.
 *
 * Full screen like a lesson. X and Escape go back to the shelf, and from the shelf Escape returns to the page the player was opened from (components/origin.tsx). Research in src/core/watch.ts.
 */

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
	ArrowLeftIcon,
	BookOpenIcon,
	CheckIcon,
	ChevronLeftIcon,
	ChevronRightIcon,
	EyeIcon,
	ExternalLinkIcon,
	LanguagesIcon,
	ListChecksIcon,
	LoaderCircleIcon,
	MoreHorizontalIcon,
	PauseIcon,
	PlayIcon,
	RepeatIcon,
	SnailIcon,
	Volume2Icon,
	XIcon,
} from "lucide-react";
import { useActivity } from "@/components/activity-dock";
import { useNotifyHub } from "@/components/server-events";
import { EmptyState, AddKeyButton } from "@/components/quiet/empty-state";
import { CapLabel } from "@/components/ui/cap-label";
import { IconSwap } from "@/components/ui/icon-swap";
import { cn } from "@/lib/utils";
import { BUTTON, PRIMARY, SECONDARY } from "@/components/ui/learn-buttons";
import {
	endEnterBlocked,
	EnterHint,
	NotSaved,
	onFocusedControl,
	PracticeTime,
	Stat,
	Stats,
	TaskEnd,
} from "@/components/task-frame";
import { DiacriticBar } from "@/components/diacritic-bar";
import { QIcon } from "@/components/quiet/icon";
import { useActiveTime } from "@/components/use-active-time";
import { switchLanguage } from "@/components/switch-language";
import { speak, useActiveLanguage } from "@/components/speech";
import { sfx, soundOn, subscribeSound, volume } from "@/components/lesson/sound";
import { readOrigin } from "@/components/origin";
import { Word } from "@/components/reading/word";

const MenuShell = dynamic(() => import("@/components/menu-shell").then((module) => module.MenuShell), {
	ssr: false,
});
const Check = dynamic(() => import("@/components/reading/check").then((module) => module.Check), {
	ssr: false,
});
import {
	conciseGloss,
	coverageBand,
	coverageKind,
	formatClock,
	GAP_CAP_MS,
	isDownloadedMediaId,
	isTikTokId,
	openOnLabel,
	LINE_DECISION_CAP_MS,
	listeningSpeed,
	LISTEN_FLOOR,
	type TargetLadderView,
	parseVideoUrl,
	PREPARE_STAGE_LINE,
	watchClockOn,
	watchXp,
	type SegmentStat,
	type VideoRecord,
	type WatchMode,
	type WatchState,
	captionLanguageName,
	SENTENCE_MAX_CHARS,
	sentenceTargets,
	type SentenceTarget,
	languageName,
	type Lang,
} from "@/src/core";
import { fillStyle } from "@/components/ui/fill";
import { ChannelLink } from "@/components/watch/channel-link";
import { useAddToRead } from "@/components/watch/read-import";
import { Shelf, type ShelfTab } from "@/components/watch/shelf";
import { forgetWatchCaches } from "@/components/watch/caches";
import { StudySections, useStudySections } from "@/components/watch/sections";
import { GetReady, useVideoPrep } from "@/components/watch/get-ready";
import { TargetLadder } from "@/components/target-ladder";
import { useDiscover } from "@/components/watch/use-discover";
import {
	loadYouTubeApi,
	PLAYER_ERROR_AUDIO,
	PLAYER_STATE,
	type PlayerEvents,
	type YTNamespace,
	type YTPlayer,
} from "@/components/watch/youtube-api";
import { useServerValue } from "@/components/use-server-value";
import { videoUrl, type DiscoverStateView, type FragmentRange } from "@/src/core";
import { SourcesNote } from "@/components/sources/sources-note";
import { keepSession, onSessionSaved, RefusedError, sendSession, type PendingSession } from "@/components/session-save";

type Stage = "shelf" | "preview" | "watch" | "questions" | "end" | "error";

const FROM_SHELF = "lannaWatchFromShelf";

interface Outcome {
	xp: number;
	correct: number;
	total: number;
	gotFirst: number;
	gotAfter: number;
	missed: number;
	queued: string[];
	rewatch: boolean;
	summary: { todayXp: number; dailyGoal: number; streak: { days: number } };
}

interface PrepareError {
	message: string;
	noCaptions?: boolean;
	canTranscribe?: boolean;
	meta?: { title: string; channel?: string; durationSec: number } | null;
	/** Another of the learner's languages the video is spoken in. */
	elsewhere?: { profile: string; english: string } | null;
}

const COLUMN = "mx-auto w-full max-w-3xl px-6";
const SLOW_RATE = 0.75;

export function WatchPlayer({
	initial,
	initialVideo,
	initialUrl,
	initialDiscover,
	initialLadder,
	initialTab,
}: {
	initial: WatchState | null;
	initialVideo?: VideoRecord | null;
	initialUrl?: string | null;
	initialDiscover?: DiscoverStateView | null;
	initialLadder?: TargetLadderView | null;
	initialTab?: ShelfTab;
}) {
	const lang = useActiveLanguage();
	const router = useRouter();
	const discover = useDiscover(initialDiscover ?? null);
	const [state, setState] = useServerValue<WatchState | null>(initial);
	const [video, setVideo] = useState<VideoRecord | null>(initialVideo ?? null);
	const [stage, setStage] = useState<Stage>(initialVideo ? "preview" : "shelf");
	const [error, setError] = useState<PrepareError | null>(null);
	const [pending, setPending] = useState<string | null>(initialUrl ?? null);
	const [failedOpenId, setFailedOpenId] = useState<string | null>(null);
	// The link being sent to the server: the shelf shows a row for it, and stays usable.
	const [starting, setStarting] = useState<string | null>(initialUrl ?? null);
	const stageRef = useRef(stage);
	stageRef.current = stage;
	const [mode, setMode] = useState<WatchMode>("step");
	const [tapped, setTapped] = useState<string[]>([]);
	const [answers, setAnswers] = useState<number[]>([]);
	const [stats, setStats] = useState<SegmentStat[]>([]);
	const [outcome, setOutcome] = useState<Outcome | null>(null);
	const [practiceMs, setPracticeMs] = useState<number | null>(null);
	const [saving, setSaving] = useState(false);
	const [saveFailed, setSaveFailed] = useState(false);
	const [saveRefused, setSaveRefused] = useState(false);
	const lastSave = useRef<PendingSession | null>(null);
	const startedAt = useRef(Date.now());
	// The watch clock counts while the video plays, and while the learner works
	// (a paused line, a question): after GAP_CAP_MS with no action it stops.
	const [videoPlaying, setVideoPlaying] = useState(false);
	const [videoReady, setVideoReady] = useState(false);
	const [deciding, setDeciding] = useState(false);
	const [decideCapped, setDecideCapped] = useState(false);
	useEffect(() => {
		setDecideCapped(false);
		if (!deciding) return;
		const t = window.setTimeout(() => setDecideCapped(true), LINE_DECISION_CAP_MS);
		return () => window.clearTimeout(t);
	}, [deciding]);
	const [idle, setIdle] = useState(false);
	const working = stage === "watch" || stage === "questions";
	useEffect(() => {
		if (!working) return;
		setIdle(false);
		let timer = window.setTimeout(() => setIdle(true), GAP_CAP_MS);
		const act = () => {
			setIdle(false);
			window.clearTimeout(timer);
			timer = window.setTimeout(() => setIdle(true), GAP_CAP_MS);
		};
		// Focus moving into the player's frame is a click on it: its own events do not reach this window.
		const events = ["pointerdown", "keydown", "wheel", "touchstart", "blur"] as const;
		for (const e of events) window.addEventListener(e, act, { passive: true });
		return () => {
			window.clearTimeout(timer);
			for (const e of events) window.removeEventListener(e, act);
		};
	}, [working]);
	const activeTime = useActiveTime("watch", "passive", {
		active: watchClockOn({
			watching: stage === "watch",
			questions: stage === "questions",
			ready: videoReady,
			playing: videoPlaying,
			deciding,
			decideCapped,
			idle,
		}),
	});

	const { feed } = useActivity();
	const notifyHub = useNotifyHub();
	const running = feed.tasks.filter((t) => t.kind === "video" && t.status === "running");
	const taskSig = feed.tasks
		.filter((t) => t.kind === "video")
		.map((t) => `${t.id}:${t.status}`)
		.join("|");
	const seenSig = useRef(taskSig);

	const load = useCallback(async () => {
		try {
			const res = await fetch(`/api/watch?tz=${new Date().getTimezoneOffset()}`);
			if (res.ok) setState((await res.json()) as WatchState);
		} catch {
			// the page keeps what it has
		}
	}, []);

	/** Prepare a pasted link. The server fetches, translates and keeps it as a
	 *  background task (the sidebar lists it, a notice says when it is ready),
	 *  so the learner is back on the shelf at once. A video already kept opens. */
	const rangeRef = useRef<FragmentRange | undefined>(undefined);
	const prepare = useCallback(
		async (url: string, transcribe = false, force = false, range?: FragmentRange) => {
			rangeRef.current = range;
			setFailedOpenId(null);
			const id = parseVideoUrl(url);
			if (!id) {
				setError({
					message:
						"That is not a YouTube, TikTok or Spotify link. Paste a youtube.com/watch, youtu.be, shorts, tiktok.com/@…/video or open.spotify.com/track link.",
				});
				setStarting(null);
				setStage("error");
				return;
			}
			setPending(url);
			setError(null);
			setStarting(url);
			try {
				const response = await fetch("/api/watch", {
					method: "POST",
					headers: { "content-type": "application/json" },
					body: JSON.stringify({
						action: "add",
						url,
						transcribe,
						force,
						background: true,
						...(range ? { range } : {}),
					}),
				});
				const body = (await response.json().catch(() => ({}))) as VideoRecord | PrepareError | { background: true };
				if (!response.ok) {
					if (
						body &&
						typeof body === "object" &&
						"message" in body &&
						typeof body.message === "string" &&
						body.message
					) {
						throw body;
					}
					throw new Error("Could not prepare this video. Try again.");
				}
				forgetWatchCaches();
				if ("background" in body) {
					setPending(null);
					void load();
					return;
				}
				if (!("segments" in body)) throw new Error("Could not prepare this video. Try again.");
				void load();
				// A kept video opens only if the learner is still on the shelf, not in another video.
				if (stageRef.current !== "shelf") return;
				setVideo(body);
				setTapped([]);
				setAnswers([]);
				setStats([]);
				setOutcome(null);
				setStage("preview");
			} catch (caughtError) {
				const preparedError: PrepareError =
					caughtError &&
					typeof caughtError === "object" &&
					"message" in caughtError &&
					typeof (caughtError as { message?: unknown }).message === "string" &&
					(caughtError as { message: string }).message
						? (caughtError as PrepareError)
						: {
								message:
									caughtError instanceof Error && caughtError.message
										? caughtError.message
										: "Could not prepare this video. Try again.",
							};
				setError(preparedError);
				setStage("error");
			} finally {
				setStarting(null);
			}
		},
		[load],
	);

	useEffect(() => {
		if (seenSig.current === taskSig) return;
		seenSig.current = taskSig;
		void load();
	}, [taskSig, load]);

	const hasActiveBackgroundPrep = running.length > 0 || (state?.preparing.length ?? 0) > 0;
	const activePrepRef = useRef(hasActiveBackgroundPrep);
	activePrepRef.current = hasActiveBackgroundPrep;

	useEffect(() => {
		if (!notifyHub) return;
		const off = notifyHub.onResync(() => {
			if (activePrepRef.current) void load();
		});
		return () => {
			off();
		};
	}, [notifyHub, load]);

	useEffect(() => {
		if (notifyHub || !hasActiveBackgroundPrep) return;
		let alive = true;
		let fallbackTimer: number | null = null;
		const scheduleFallback = () => {
			fallbackTimer = window.setTimeout(() => {
				if (!alive || !activePrepRef.current) return;
				void load();
				scheduleFallback();
			}, 10_000);
		};
		scheduleFallback();
		return () => {
			alive = false;
			if (fallbackTimer !== null) window.clearTimeout(fallbackTimer);
		};
	}, [notifyHub, hasActiveBackgroundPrep, load]);

	const kicked = useRef(false);
	useEffect(() => {
		if (kicked.current || !initialUrl || initialVideo) return;
		kicked.current = true;
		void prepare(initialUrl, false, false, rangeRef.current);
	}, [initialUrl, initialVideo, prepare]);

	/** The video is in another language of the learner's: run that language and
	 *  open the link there, where the page prepares it. */
	const [moving, setMoving] = useState(false);
	const [moveError, setMoveError] = useState<string | null>(null);
	const moveTo = useCallback(async (to: { profile: string; english: string }, url: string) => {
		setMoving(true);
		setMoveError(null);
		try {
			await switchLanguage(to.profile, to.english, `/watch?url=${encodeURIComponent(url)}`);
		} catch (err) {
			setMoveError(err instanceof Error ? err.message : String(err));
			setMoving(false);
		}
	}, []);

	const remove = useCallback(
		async (id: string) => {
			try {
				await fetch("/api/watch", {
					method: "POST",
					headers: { "content-type": "application/json" },
					body: JSON.stringify({ action: "delete", videoId: id }),
				});
			} catch {
				// the list below says what is still there
			}
			forgetWatchCaches();
			void load();
		},
		[load],
	);

	/** A regenerate in flight for the open video: pressed at `at`, then the
	 *  background task; the preview says so, opens the new version when the
	 *  task is done, and shows the task's error when it failed. */
	const [regen, setRegen] = useState<{
		id: string;
		at: number;
		kind: RegenKind;
		error?: string;
	} | null>(null);
	const regenTask = regen ? feed.tasks.find((t) => t.id === `video:${regen.id}`) : undefined;
	const openRef = useRef<(id: string) => void>(() => {});
	useEffect(() => {
		if (!regen || regen.error || !regenTask || regenTask.status === "running" || (regenTask.finishedAt ?? 0) < regen.at)
			return;
		if (regenTask.status === "done") {
			setRegen(null);
			if (stageRef.current === "preview") openRef.current(regen.id);
		} else
			setRegen({
				...regen,
				error: regenTask.error ?? "Something went wrong. Try again.",
			});
	}, [regen, regenTask]);

	const open = (id: string) => {
		setFailedOpenId(null);
		setPending(null);
		setError(null);
		void fetch(`/api/watch?id=${encodeURIComponent(id)}`)
			.then(async (response) => {
				const body = (await response.json().catch(() => ({}))) as VideoRecord & { message?: string };
				if (!response.ok || !("segments" in body)) {
					throw new Error(
						typeof body?.message === "string" && body.message ? body.message : "Could not open this video. Try again.",
					);
				}
				return body;
			})
			.then((loadedVideo) => {
				setFailedOpenId(null);
				setVideo(loadedVideo);
				setTapped([]);
				setAnswers([]);
				setStats([]);
				setOutcome(null);
				setStage("preview");
				if (new URLSearchParams(window.location.search).get("id") !== id)
					window.history.pushState(
						{ ...window.history.state, [FROM_SHELF]: true },
						"",
						`/watch?id=${encodeURIComponent(id)}`,
					);
			})
			.catch((caughtError: unknown) => {
				setFailedOpenId(id);
				setError({
					message:
						caughtError instanceof Error && caughtError.message
							? caughtError.message
							: "Could not open this video. Try again.",
				});
				setStage("error");
			});
	};
	openRef.current = open;

	/** Back to the shelf, the way the video was reached: a video opened from the
	 *  shelf goes back in the browser's history, so Back and X agree. */
	const leave = useCallback(() => {
		const state = window.history.state as Record<string, unknown> | null;
		if (state?.[FROM_SHELF]) {
			window.history.back();
			return;
		}
		setStage("shelf");
		const params = new URLSearchParams(window.location.search);
		if (!params.has("id")) return;
		params.delete("id");
		window.history.replaceState(window.history.state, "", params.size ? `/watch?${params}` : "/watch");
	}, []);

	/** Translate the open video's kept lines again: a background task like a
	 *  regenerate, without fetching the captions. */
	const translate = async (id: string) => {
		const at = Date.now();
		setRegen({ id, at, kind: "translate" });
		try {
			const response = await fetch("/api/watch", {
				method: "POST",
				headers: { "content-type": "application/json" },
				body: JSON.stringify({ action: "translate", videoId: id }),
			});
			if (response.ok) return;
			const body = (await response.json().catch(() => ({}))) as {
				message?: string;
			};
			setRegen({
				id,
				at,
				kind: "translate",
				error:
					typeof body?.message === "string" && body.message
						? body.message
						: "Could not start translating this video. Try again.",
			});
		} catch {
			setRegen({
				id,
				at,
				kind: "translate",
				error: "Could not reach the app. Try again.",
			});
		}
	};

	const start = useCallback(
		(selectedMode: WatchMode) => {
			setMode(selectedMode);
			setTapped([]);
			setAnswers([]);
			setStats([]);
			setOutcome(null);
			setPracticeMs(null);
			setSaveFailed(false);
			setSaveRefused(false);
			startedAt.current = Date.now();
			activeTime.restart();
			setStage("watch");
		},
		[activeTime],
	);

	const finish = useCallback(
		async (all: number[], segStats: SegmentStat[]) => {
			if (!video || saving) return;
			setSaving(true);
			setSaveFailed(false);
			setSaveRefused(false);
			setStage("end");
			sfx.done();
			const activeMs = activeTime.finish();
			setPracticeMs(activeMs);
			try {
				lastSave.current = keepSession(lang?.code ?? "sk", "/api/watch", {
					action: "finish",
					videoId: video.id,
					mode,
					stats: segStats,
					answers: all,
					tapped,
					ms: Date.now() - startedAt.current,
					activeMs,
					tz: new Date().getTimezoneOffset(),
				});
				setOutcome(await sendSession<Outcome>(lastSave.current));
				void load();
			} catch (err) {
				setSaveFailed(true);
				setSaveRefused(err instanceof RefusedError);
				const correct = video.questions.filter((q, i) => all[i] === q.answer).length;
				const gotFirst = segStats.filter((s) => s.got === "first").length;
				const gotAfter = segStats.filter((s) => s.got === "after").length;
				setOutcome({
					xp: watchXp(video.segments.length, gotFirst, gotAfter, correct, false),
					correct,
					total: video.questions.length,
					gotFirst,
					gotAfter,
					missed: segStats.filter((s) => s.got === "no").length,
					queued: [],
					rewatch: false,
					summary: { todayXp: 0, dailyGoal: 50, streak: { days: 0 } },
				});
			} finally {
				setSaving(false);
			}
		},
		[video, saving, mode, tapped, load, activeTime, lang],
	);

	const retrySave = async () => {
		if (!lastSave.current || saving) return;
		setSaving(true);
		try {
			setOutcome(await sendSession<Outcome>(lastSave.current));
			setSaveFailed(false);
			setSaveRefused(false);
			void load();
		} catch (err) {
			setSaveFailed(true);
			setSaveRefused(err instanceof RefusedError);
		} finally {
			setSaving(false);
		}
	};

	useEffect(() => {
		const session = lastSave.current;
		if (!saveFailed || saveRefused || !session) return;
		return onSessionSaved(session.id, (saved) => {
			setOutcome(saved as Outcome);
			setSaveFailed(false);
			void load();
		});
	}, [saveFailed, saveRefused, load]);

	useEffect(() => {
		const onKey = (event: KeyboardEvent) => {
			if (
				event.key !== "Escape" ||
				document.querySelector("[data-word-popover]") ||
				document.querySelector("[role=dialog]") ||
				document.querySelector("[role=menu]") ||
				document.querySelector("[data-lanna-menu]")
			)
				return;
			if (stageRef.current === "shelf") router.push(readOrigin());
			else leave();
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, [router, leave]);

	// The browser's Back, a mouse's back button included, closes a video opened from the shelf; Forward opens it again.
	useEffect(() => {
		const onPop = () => {
			const id = new URLSearchParams(window.location.search).get("id");
			if (!id) setStage("shelf");
			else if (stageRef.current === "shelf") openRef.current(id);
		};
		window.addEventListener("popstate", onPop);
		return () => window.removeEventListener("popstate", onPop);
	}, []);

	const onTap = (key: string) => setTapped((t) => (t.includes(key) ? t : [...t, key]));

	if (stage === "error") {
		return (
			<Frame>
				<div className="mx-auto w-full max-w-3xl px-6 pt-[8vh]">
					<EmptyState
						testid="watch-error"
						title={
							error?.elsewhere
								? `This video is in ${error.elsewhere.english}`
								: failedOpenId
									? "This video could not be opened"
									: "This video could not be prepared"
						}
						action={
							error?.elsewhere && pending ? (
								<button
									type="button"
									onClick={() => void moveTo(error.elsewhere!, pending)}
									disabled={moving}
									className="q-btn primary"
									data-testid="watch-move"
								>
									{moving ? "Switching…" : `Switch to ${error.elsewhere.english} and add it`}
								</button>
							) : error?.noCaptions && error.canTranscribe && pending ? (
								<button
									type="button"
									onClick={() => void prepare(pending, true)}
									className="q-btn primary"
									data-testid="watch-transcribe"
								>
									Transcribe the audio
								</button>
							) : failedOpenId ? (
								<button type="button" onClick={() => open(failedOpenId)} className="q-btn primary">
									Try again
								</button>
							) : state?.canPrepare === false ? (
								<AddKeyButton />
							) : pending ? (
								<button type="button" onClick={() => void prepare(pending)} className="q-btn primary">
									Try again
								</button>
							) : undefined
						}
						secondary={
							<button type="button" onClick={() => setStage("shelf")} className="q-btn ghost">
								Pick another video
							</button>
						}
					>
						{error?.meta?.title && <p lang={lang?.code}>{error.meta.title}</p>}
						<p>{error?.message ?? "Something went wrong."}</p>
						{moveError && <p role="alert">{moveError}</p>}
						<p>Videos you have already prepared still play from My videos.</p>
					</EmptyState>
				</div>
			</Frame>
		);
	}

	if (stage === "shelf" || !video) {
		return (
			<Shelf
				state={state}
				running={running}
				starting={starting}
				discover={discover}
				initialTab={initialTab}
				onOpen={open}
				onPrepare={(url, range) => void prepare(url, false, false, range)}
				onDelete={(id) => void remove(id)}
			/>
		);
	}

	if (stage === "preview") {
		const libraryEntry = state?.library.find((entry) => entry.id === video.id);
		return (
			<Frame strip={false}>
				<Preview
					video={video}
					mode={mode}
					watched={(libraryEntry?.watches ?? 0) > 0}
					canFind={state?.canPrepare !== false}
					initialLadder={video.id === initialVideo?.id ? initialLadder : undefined}
					translateInto={state?.translateInto ?? "en"}
					onShelf={leave}
					onStart={start}
					onVideo={setVideo}
					regenerating={
						!!regen && regen.id === video.id && !regen.error
							? {
									kind: regen.kind,
									step:
										regenTask?.status === "running"
											? regenTask.step
											: regen.kind === "translate"
												? PREPARE_STAGE_LINE.translating
												: PREPARE_STAGE_LINE.captions,
								}
							: null
					}
					regenError={regen?.id === video.id && regen.error ? { kind: regen.kind, message: regen.error } : undefined}
					onTranslate={() => void translate(video.id)}
					onRegenerate={() => {
						setRegen({ id: video.id, at: Date.now(), kind: "regenerate" });
						void prepare(
							isTikTokId(video.id) ? videoUrl(video.id, video.channel) : video.url,
							video.source.kind === "transcription",
							true,
							video.fragment
								? {
										startSec: video.fragment.startSec,
										endSec: video.fragment.endSec,
									}
								: undefined,
						);
					}}
				/>
			</Frame>
		);
	}

	if (stage === "questions") {
		return (
			<Frame strip={false}>
				<TopBar
					video={video}
					step={`Question ${Math.min(answers.length + 1, video.questions.length)} of ${video.questions.length}`}
					progress={video.questions.length ? answers.length / video.questions.length : 1}
					onShelf={leave}
				/>
				<Check
					questions={video.questions}
					answers={answers}
					onAnswer={(i) => {
						const all = [...answers, i];
						setAnswers(all);
						if (all.length >= video.questions.length) void finish(all, stats);
					}}
				/>
			</Frame>
		);
	}

	if (stage === "end") {
		return (
			<Frame>
				<End
					video={video}
					stats={stats}
					outcome={outcome}
					practiceMs={practiceMs}
					saving={saving}
					failed={saveFailed}
					refused={saveRefused}
					onRetrySave={() => void retrySave()}
					mode={mode}
					tapped={tapped}
					onAgain={() => setStage("preview")}
					onShelf={leave}
				/>
			</Frame>
		);
	}

	return (
		<Frame strip={false}>
			<Screen
				video={video}
				mode={mode}
				tapped={tapped}
				onTap={onTap}
				onMode={setMode}
				onShelf={leave}
				onPlaying={setVideoPlaying}
				onReady={setVideoReady}
				onDeciding={setDeciding}
				onDone={(segStats) => {
					setStats(segStats);
					if (video.questions.length) setStage("questions");
					else void finish([], segStats);
				}}
			/>
		</Frame>
	);
}

// ─── Chrome ─────────────────────────────────────────────────────────────────

function Frame({ children, strip = true }: { children: React.ReactNode; strip?: boolean }) {
	return (
		<>
			<div className="fixed inset-y-0 right-0 left-0 z-40 flex flex-col bg-background md:left-[var(--sidebar-cols,3.25rem)]">
				{strip && <div className="lanna-drag absolute inset-x-0 top-0 h-13" aria-hidden="true" />}
				{children}
			</div>
		</>
	);
}

function TopBar({
	video,
	step,
	progress,
	onShelf,
	right,
}: {
	video: VideoRecord;
	step: string;
	progress: number;
	onShelf: () => void;
	right?: React.ReactNode;
}) {
	const lang = useActiveLanguage();
	return (
		<div className="lanna-drag lanna-wco-gutter shrink-0 select-none">
			<div className={cn(COLUMN, "flex h-16 items-center gap-4 pt-2")}>
				<button
					type="button"
					onClick={onShelf}
					aria-label="Back to your videos"
					title="Back to your videos"
					className="-ml-1.5 rounded-lg p-1.5 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
					data-testid="watch-leave"
				>
					<XIcon className="size-5" />
				</button>
				<div className="min-w-0 flex-1">
					<p className="truncate font-ui text-sm font-[600] text-foreground" lang={lang?.code}>
						{video.title} <span className="text-muted-foreground">· {step}</span>
					</p>
					<div
						role="progressbar"
						aria-valuemin={0}
						aria-valuemax={100}
						aria-valuenow={Math.round(progress * 100)}
						className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-accent"
					>
						<div className="lanna-fill rounded-full bg-teal" style={fillStyle(Math.max(0.02, progress))} />
					</div>
				</div>
				{right}
			</div>
		</div>
	);
}

// ─── The pre-watch pass ─────────────────────────────────────────────────────

type RegenKind = "regenerate" | "translate";

export function Preview({
	video,
	mode,
	watched,
	canFind,
	initialLadder,
	onShelf,
	onStart,
	onRegenerate,
	onTranslate,
	onVideo,
	regenerating,
	regenError,
	translateInto,
}: {
	video: VideoRecord;
	mode: WatchMode;
	watched: boolean;
	canFind: boolean;
	initialLadder?: TargetLadderView | null;
	translateInto: Lang;
	onShelf: () => void;
	onStart: (mode: WatchMode) => void;
	onRegenerate: () => void;
	onTranslate: () => void;
	onVideo: (video: VideoRecord) => void;
	regenerating: { kind: RegenKind; step: string } | null;
	regenError?: { kind: RegenKind; message: string };
}) {
	const lang = useActiveLanguage();
	const readIn = useAddToRead();
	const readBusy = readIn.busyId === video.id;
	const prep = useVideoPrep(video.id);
	const canShowSections = video.source.trackLang === video.lang;
	const sections = useStudySections(video.id, canShowSections);
	const [sectionsRequested, setSectionsRequested] = useState(false);
	const [marking, setMarking] = useState<string | null>(null);
	const [marked, setMarked] = useState<string[]>([]);

	useEffect(() => {
		setSectionsRequested(false);
		setMarked([]);
	}, [video.id]);

	const markKnown = async (word: { slug?: string; lemma: string }) => {
		if (!word.slug) return;
		setMarking(word.slug);
		try {
			const response = await fetch("/api/words/known", {
				method: "POST",
				headers: { "content-type": "application/json" },
				body: JSON.stringify({ slug: word.slug, known: true }),
			});
			if (!response.ok) throw new Error(`HTTP ${response.status}`);
			const refreshed = await fetch(`/api/watch?id=${encodeURIComponent(video.id)}`);
			if (refreshed.ok) onVideo((await refreshed.json()) as VideoRecord);
			setMarked((previous) => [...previous, word.lemma]);
		} catch {
			// Keep the word listed if the request fails; the next open measures again.
		} finally {
			setMarking(null);
		}
	};

	const band = coverageBand(video.coverage);
	const pct = Math.round(video.coverage * 100);
	const kind = coverageKind({
		lang: video.lang,
		trackLang: video.source.trackLang,
		estimated: video.coverageEstimated,
	});
	const tone = band.band === "comfortable" || band.band === "stretch" ? "text-teal-2" : "text-miss";
	const prepLead = kind !== "none" && (band.band === "hard" || band.band === "too-hard") && !prep.record && canFind;
	const sectionsVisible = watched || !!sections.record || sectionsRequested;

	useEffect(() => {
		const onKey = (event: KeyboardEvent) => {
			if (
				event.key === "Enter" &&
				!(event.target instanceof HTMLButtonElement) &&
				!(event.target instanceof HTMLAnchorElement) &&
				!(event.target instanceof HTMLInputElement) &&
				!(event.target instanceof HTMLTextAreaElement) &&
				!document.querySelector("[role=menu]") &&
				!document.querySelector("[data-lanna-menu]")
			) {
				event.preventDefault();
				onStart(mode);
			}
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, [onStart, mode]);

	const openSectionsFromMenu = () => {
		setSectionsRequested(true);
		if (!sections.record && !sections.busy && canFind) void sections.find(false);
	};

	return (
		<>
			<div className="lanna-drag lanna-wco-gutter shrink-0 select-none">
				<div className={cn(COLUMN, "flex h-14 items-center justify-between pt-1")}>
					<button
						type="button"
						onClick={onShelf}
						aria-label="Back to your videos"
						className="lanna-no-drag -ml-2 inline-flex h-9 items-center gap-1.5 rounded-lg px-2 font-ui text-sm font-[550] text-muted-foreground transition-colors hover:bg-accent hover:text-foreground pointer-coarse:h-11"
						data-testid="watch-leave"
					>
						<ArrowLeftIcon className="size-4" strokeWidth={1.8} />
						<CapLabel>Media</CapLabel>
					</button>
					<PreviewActionsMenu
						video={video}
						canFind={canFind}
						readBusy={readBusy}
						regenerating={regenerating}
						showSectionsAction={canShowSections && !sectionsVisible}
						onAddToRead={() => readIn.add(video.id)}
						onShowSections={openSectionsFromMenu}
						onRegenerate={onRegenerate}
					/>
				</div>
			</div>

			<div className="flex flex-1 flex-col overflow-y-auto pb-12 pt-2">
				<div className={cn(COLUMN, "lanna-rise")} data-testid="watch-preview">
					<p className="font-ui text-[13px] font-[500] text-ink-3">
						{video.channel && (
							<>
								<ChannelLink id={video.channelId} name={video.channel} />
								{" · "}
							</>
						)}
						{formatClock(video.durationSec)}
						{video.fragment
							? ` (${formatClock(video.fragment.startSec)}–${formatClock(video.fragment.endSec)} of ${formatClock(video.fragment.ofSec)})`
							: ""}
						{" · "}
						{video.segments.length} {video.segments.length === 1 ? "line" : "lines"}
						{video.source.trackLang !== video.lang ? ` · ${captionLanguageName(video.source.trackLang)} captions` : ""}
					</p>

					<h1
						className="mt-1.5 font-ui text-2xl font-[600] leading-[1.2] tracking-[-0.015em] text-foreground sm:text-[28px]"
						lang={video.lang}
					>
						{video.title}
					</h1>

					<div className="mt-5 rounded-xl border bg-card px-5 py-4" data-testid="watch-coverage">
						<div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
							<div className="flex min-w-0 items-center gap-3.5">
								{kind !== "none" && <Ring value={video.coverage} floor={LISTEN_FLOOR} tone={tone} />}
								<div className="min-w-0">
									<p
										className={cn(
											"font-ui text-lg font-[600] leading-tight",
											kind === "none" ? "text-foreground" : tone,
										)}
									>
										{kind === "none" ? `${captionLanguageName(video.source.trackLang)} captions` : band.title}
									</p>
									<p className="mt-0.5 font-prose text-sm text-muted-foreground">
										{kind === "none"
											? "Not matched to your words"
											: `${kind === "estimated" ? "About " : ""}${pct}% known · ${video.unknownCount} new ${video.unknownCount === 1 ? "word" : "words"}`}
									</p>
								</div>
							</div>

							<div className="flex shrink-0 flex-wrap items-center gap-2">
								{prepLead ? (
									<>
										<button
											type="button"
											disabled={prep.busy || !canFind}
											onClick={() => void prep.make(false)}
											className={cn(PRIMARY, "h-10 px-4")}
											data-testid="watch-prep-make"
										>
											{prep.busy && <LoaderCircleIcon className="size-4 animate-spin" />}
											<CapLabel>{prep.busy ? "Getting ready…" : "Get ready"}</CapLabel>
										</button>
										<button
											type="button"
											onClick={() => onStart(mode)}
											className={cn(SECONDARY, "h-10 px-4")}
											data-testid="watch-start"
										>
											<PlayIcon className="size-3.5 translate-x-[0.5px] fill-current" />
											<CapLabel>Watch</CapLabel>
										</button>
									</>
								) : (
									<>
										<button
											type="button"
											onClick={() => onStart(mode)}
											className={cn(PRIMARY, "h-10 px-4")}
											data-testid="watch-start"
										>
											<PlayIcon className="size-3.5 translate-x-[0.5px] fill-current" />
											<CapLabel>Watch</CapLabel>
											<kbd className="hidden rounded border border-current/25 px-1.5 font-ui text-[11px] font-[600] opacity-80 pointer-fine:inline-flex">
												Enter
											</kbd>
										</button>
										{!prep.record && prep.record !== undefined && canFind && (
											<button
												type="button"
												disabled={prep.busy}
												onClick={() => void prep.make(false)}
												className={cn(SECONDARY, "h-10 px-4")}
												data-testid="watch-prep-make"
											>
												{prep.busy && <LoaderCircleIcon className="size-4 animate-spin" />}
												<CapLabel>{prep.busy ? "Getting ready…" : "Get ready"}</CapLabel>
											</button>
										)}
									</>
								)}
							</div>
						</div>
						{prep.error && (
							<p className="mt-3 font-prose text-sm text-miss" role="alert">
								{prep.error}
							</p>
						)}
					</div>

					<TranslationBanner
						video={video}
						translateInto={translateInto}
						canFind={canFind}
						regenerating={regenerating}
						regenError={regenError}
						onTranslate={onTranslate}
					/>

					{regenerating?.kind === "regenerate" && (
						<div
							className="mt-3.5 flex items-center gap-2.5 rounded-xl border bg-card px-4 py-3 font-prose text-sm text-muted-foreground"
							aria-live="polite"
							data-testid="watch-regenerate-step"
						>
							<LoaderCircleIcon className="size-4 shrink-0 animate-spin" />
							<span>{regenerating.step}</span>
						</div>
					)}
					{regenError?.kind === "regenerate" && (
						<p className="mt-3 font-prose text-sm text-miss" role="alert" data-testid="watch-regenerate-error">
							{regenError.message}
						</p>
					)}
					{readIn.error && (
						<p className="mt-3 font-prose text-sm text-miss" role="alert" data-testid="watch-add-to-read-error">
							{readIn.error}
						</p>
					)}

					{kind !== "none" && video.coverage < LISTEN_FLOOR && (
						<TargetLadder
							key={`${video.id}:${video.coverage}`}
							initial={initialLadder}
							kind="watch"
							targetId={video.id}
							onAction={(actionKind) => {
								if (actionKind === "watch-prep") {
									document.getElementById("watch-prep")?.scrollIntoView({ behavior: "smooth", block: "start" });
								} else if (actionKind === "watch-sections") {
									flushSync(openSectionsFromMenu);
									document.getElementById("watch-sections")?.scrollIntoView({ behavior: "smooth", block: "start" });
								} else if (actionKind === "watch-step") {
									onStart("step");
								} else if (actionKind === "watch-flow") {
									onStart("flow");
								}
							}}
						/>
					)}

					<div id="watch-prep">
						<GetReady video={video} canFind={canFind} prep={prep} />
					</div>

					{video.preTeach.length > 0 && (
						<section className="mt-7" data-testid="watch-preteach">
							<div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
								<h2 className="font-ui text-sm font-[600] text-foreground">Key words</h2>
								<p className="font-prose text-[13px] text-ink-3" role="status">
									{marked.length ? `${marked.join(", ")} marked as known` : "Tick words you know"}
								</p>
							</div>
							<ul className="mt-2.5 divide-y divide-border/60 overflow-hidden rounded-xl border bg-card">
								{video.preTeach.map((word) => {
									const displayGloss = conciseGloss(word.gloss);
									return (
										<li
											key={word.slug ?? word.lemma}
											className={cn("flex items-center gap-3 px-3.5 py-2.5", marking === word.slug && "opacity-60")}
										>
											<button
												type="button"
												onClick={() => void speak(word.lemma).catch(() => {})}
												aria-label={`Play ${word.lemma}`}
												className="flex size-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-foreground pointer-coarse:size-10"
											>
												<Volume2Icon className="size-4" strokeWidth={1.6} />
											</button>
											<span className="min-w-0 flex-1">
												<span className="flex items-baseline gap-2.5">
													<span className="shrink-0 font-ui text-[15px] font-[600] text-foreground" lang={lang?.code}>
														{word.lemma}
													</span>
													<span className="truncate font-prose text-[15px] text-ink-2" title={word.gloss}>
														{displayGloss}
													</span>
												</span>
												{word.example && (
													<span
														className="mt-0.5 block truncate font-prose text-xs text-ink-3"
														lang={lang?.code}
														title={word.example}
													>
														{word.example}
													</span>
												)}
											</span>
											<span className="flex shrink-0 items-center gap-1.5">
												{word.count > 1 && (
													<span className="font-ui text-xs tabular-nums text-ink-3">{word.count}×</span>
												)}
												{word.slug && (
													<button
														type="button"
														disabled={marking !== null}
														onClick={() => void markKnown(word)}
														aria-label={`I know ${word.lemma}`}
														title="I know this"
														className="flex size-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-teal-2 disabled:opacity-50 pointer-coarse:size-10"
														data-testid="watch-preteach-known"
													>
														{marking === word.slug ? (
															<LoaderCircleIcon className="size-4 animate-spin" />
														) : (
															<CheckIcon className="size-4" strokeWidth={2} />
														)}
													</button>
												)}
											</span>
										</li>
									);
								})}
							</ul>
						</section>
					)}

					{canShowSections && sectionsVisible && (
						<div id="watch-sections">
							<StudySections video={video} canFind={canFind} state={sections} />
						</div>
					)}
				</div>
			</div>
		</>
	);
}

export function TranslationBanner({
	video,
	translateInto,
	canFind,
	regenerating,
	regenError,
	onTranslate,
}: {
	video: Pick<VideoRecord, "translatedBy" | "translatedInto" | "untranslated" | "translationError">;
	translateInto: Lang;
	canFind: boolean;
	regenerating: { kind: RegenKind; step: string } | null;
	regenError?: { kind: RegenKind; message: string };
	onTranslate: () => void;
}) {
	const into = languageName(translateInto);
	const translationGap =
		video.translatedBy === "none"
			? "No translation yet"
			: (video.translatedInto ?? "en") !== translateInto
				? `Translated into ${languageName(video.translatedInto ?? "en")}, not ${into}`
				: video.untranslated
					? `${video.untranslated} ${video.untranslated === 1 ? "line has" : "lines have"} no translation`
					: null;
	const translating = regenerating?.kind === "translate";
	if (!translationGap && !translating && regenError?.kind !== "translate") return null;
	return (
		<div
			className="mt-3.5 flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card px-5 py-3.5"
			aria-live="polite"
			data-testid="watch-translate"
		>
			<div className="min-w-0 flex-1 basis-56">
				<p className="font-ui text-sm font-[600] text-foreground">
					{translating ? `Translating into ${into}` : (translationGap ?? `Translate into ${into}`)}
				</p>
				{translating ? (
					<p className="mt-0.5 font-prose text-sm text-muted-foreground" data-testid="watch-translate-step">
						{regenerating.step}
					</p>
				) : regenError?.kind === "translate" || video.translationError ? (
					<p className="mt-0.5 font-prose text-sm text-miss" role="alert" data-testid="watch-translate-error">
						{regenError?.kind === "translate" ? regenError.message : video.translationError}
					</p>
				) : null}
			</div>
			<button
				type="button"
				onClick={onTranslate}
				disabled={!!regenerating || !canFind}
				aria-busy={translating}
				className={cn(SECONDARY, "h-9 px-3.5")}
				data-testid="watch-translate-button"
			>
				{translating ? (
					<LoaderCircleIcon className="size-4 animate-spin" />
				) : (
					<LanguagesIcon className="size-4" strokeWidth={1.6} />
				)}
				<CapLabel>{translating ? "Translating…" : "Translate"}</CapLabel>
			</button>
		</div>
	);
}

function PreviewActionsMenu({
	video,
	canFind,
	readBusy,
	regenerating,
	showSectionsAction,
	onAddToRead,
	onShowSections,
	onRegenerate,
}: {
	video: VideoRecord;
	canFind: boolean;
	readBusy: boolean;
	regenerating: { kind: RegenKind; step: string } | null;
	showSectionsAction: boolean;
	onAddToRead: () => void;
	onShowSections: () => void;
	onRegenerate: () => void;
}) {
	const [open, setOpen] = useState(false);
	const triggerRef = useRef<HTMLButtonElement>(null);

	useEffect(() => {
		if (!open) return;
		const closeOnOutsideClick = (event: PointerEvent) => {
			const target = event.target as HTMLElement | null;
			if (triggerRef.current?.contains(target) || target?.closest("[data-lanna-menu]")) return;
			setOpen(false);
		};
		const closeOnEscape = (event: KeyboardEvent) => {
			if (event.key !== "Escape") return;
			event.stopPropagation();
			setOpen(false);
		};
		document.addEventListener("pointerdown", closeOnOutsideClick);
		document.addEventListener("keydown", closeOnEscape, true);
		return () => {
			document.removeEventListener("pointerdown", closeOnOutsideClick);
			document.removeEventListener("keydown", closeOnEscape, true);
		};
	}, [open]);

	const itemClass =
		"flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left font-ui text-[13px] font-[550] text-foreground transition-colors hover:bg-well disabled:pointer-events-none disabled:opacity-50";

	return (
		<div className="relative">
			<button
				ref={triggerRef}
				type="button"
				onClick={() => setOpen((current) => !current)}
				aria-label="More video actions"
				aria-haspopup="menu"
				aria-expanded={open}
				className="lanna-no-drag -mr-1.5 inline-flex size-9 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-foreground pointer-coarse:size-11"
				data-testid="watch-preview-menu-trigger"
			>
				<MoreHorizontalIcon className="size-5" strokeWidth={1.8} />
			</button>

			{open && (
				<MenuShell
					anchorRef={triggerRef}
					testid="watch-preview-menu"
					preferredSide="down"
					align="right"
					menuClass="flex w-52 flex-col gap-0.5 rounded-xl border border-border/80 bg-card p-1.5 shadow-raise-hi"
				>
					<div role="menu" aria-label="Video actions" className="flex flex-col gap-0.5">
						<button
							type="button"
							role="menuitem"
							disabled={readBusy}
							onClick={() => {
								setOpen(false);
								onAddToRead();
							}}
							className={itemClass}
							data-testid="watch-add-to-read"
						>
							<BookOpenIcon className="size-4 shrink-0 text-muted-foreground" strokeWidth={1.6} />
							<CapLabel>{readBusy ? "Adding…" : "Add to Read"}</CapLabel>
						</button>
						{showSectionsAction && (
							<button
								type="button"
								role="menuitem"
								disabled={!canFind}
								onClick={() => {
									setOpen(false);
									onShowSections();
								}}
								className={itemClass}
								data-testid="watch-menu-sections"
							>
								<ListChecksIcon className="size-4 shrink-0 text-muted-foreground" strokeWidth={1.6} />
								<CapLabel>Study sections</CapLabel>
							</button>
						)}
						<a
							role="menuitem"
							href={videoUrl(video.id, video.channel)}
							target="_blank"
							rel="noreferrer"
							onClick={() => setOpen(false)}
							className={itemClass}
							data-testid="watch-preview-youtube"
						>
							<ExternalLinkIcon className="size-4 shrink-0 text-muted-foreground" strokeWidth={1.6} />
							<CapLabel>{openOnLabel(video.id)}</CapLabel>
						</a>
						<div className="my-1 h-px bg-border/60" role="separator" />
						<button
							type="button"
							role="menuitem"
							disabled={!!regenerating || !canFind}
							onClick={() => {
								setOpen(false);
								onRegenerate();
							}}
							className={itemClass}
							data-testid="watch-regenerate"
						>
							{regenerating?.kind === "regenerate" ? (
								<LoaderCircleIcon className="size-4 shrink-0 animate-spin text-muted-foreground" />
							) : (
								<RepeatIcon className="size-4 shrink-0 text-muted-foreground" strokeWidth={1.6} />
							)}
							<CapLabel>{regenerating?.kind === "regenerate" ? "Regenerating…" : "Regenerate"}</CapLabel>
						</button>
					</div>
				</MenuShell>
			)}
		</div>
	);
}

function Ring({ value, floor, tone }: { value: number; floor: number; tone: string }) {
	const radius = 24;
	const circumference = 2 * Math.PI * radius;
	const angle = (proportion: number) => -90 + proportion * 360;
	const mark = (proportion: number, markRadius: number) => ({
		x: 32 + markRadius * Math.cos((angle(proportion) * Math.PI) / 180),
		y: 32 + markRadius * Math.sin((angle(proportion) * Math.PI) / 180),
	});
	const innerTick = mark(floor, radius - 3);
	const outerTick = mark(floor, radius + 3);
	return (
		<svg viewBox="0 0 64 64" className="size-14 shrink-0" aria-hidden="true">
			<circle cx="32" cy="32" r={radius} fill="none" stroke="currentColor" strokeWidth="5.5" className="text-well-2" />
			<circle
				cx="32"
				cy="32"
				r={radius}
				fill="none"
				stroke="currentColor"
				strokeWidth="5.5"
				strokeLinecap="round"
				className={tone}
				strokeDasharray={`${circumference * Math.max(0.01, value)} ${circumference}`}
				transform="rotate(-90 32 32)"
			/>
			<line
				x1={innerTick.x}
				y1={innerTick.y}
				x2={outerTick.x}
				y2={outerTick.y}
				stroke="currentColor"
				strokeWidth="2"
				strokeLinecap="round"
				className="text-ink-2"
			/>
			<text x="32" y="36" textAnchor="middle" className="fill-current font-ui text-[14px] font-[600] text-foreground">
				{Math.round(value * 100)}%
			</text>
		</svg>
	);
}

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

function Screen({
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

// ─── The end ────────────────────────────────────────────────────────────────

/** A verdict on one sentence, as the server answers it. */
interface SentenceReply {
	ok: boolean;
	corrected: string;
	why: string;
	cached: boolean;
	xp: number;
}

/** The end's sentence step: one sentence for each word the video gave
 *  (docs/plans/watch-sentences.md). The meaning shows after the first try. */
function SentenceStep({ videoId, targets }: { videoId: string; targets: SentenceTarget[] }) {
	return (
		<section className="mt-10 text-left" data-testid="watch-sentences">
			<h2 className="q-sh">Use the words</h2>
			<p className="mt-1 font-prose text-sm text-ink-3">
				Write one sentence with each word, in any form. The meaning shows after your first try.
			</p>
			<ol className="mt-4 flex flex-col gap-3">
				{targets.map((t) => (
					<SentenceRow key={t.lemma} videoId={videoId} target={t} />
				))}
			</ol>
		</section>
	);
}

function SentenceRow({ videoId, target }: { videoId: string; target: SentenceTarget }) {
	const lang = useActiveLanguage();
	const [text, setText] = useState("");
	const [busy, setBusy] = useState(false);
	const [reply, setReply] = useState<SentenceReply | null>(null);
	const [error, setError] = useState<string | null>(null);
	const accepted = reply?.ok === true;
	const submit = async (event: React.FormEvent) => {
		event.preventDefault();
		const sentence = text.trim();
		if (busy || accepted || !sentence) return;
		setBusy(true);
		setError(null);
		try {
			const response = await fetch("/api/watch", {
				method: "POST",
				headers: { "content-type": "application/json" },
				body: JSON.stringify({
					action: "sentence",
					videoId,
					lemma: target.lemma,
					sentence,
					tz: new Date().getTimezoneOffset(),
				}),
			});
			const body = (await response.json().catch(() => ({}))) as Partial<SentenceReply> & { message?: string };
			if (!response.ok || typeof body.ok !== "boolean") {
				throw new Error(
					typeof body?.message === "string" && body.message
						? body.message
						: "Could not check your sentence. Try again.",
				);
			}
			setReply(body as SentenceReply);
		} catch (caughtError) {
			setError(
				caughtError instanceof Error && caughtError.message
					? caughtError.message
					: "Could not check your sentence. Try again.",
			);
		} finally {
			setBusy(false);
		}
	};
	return (
		<li className="q-card px-4 py-3.5" data-testid="watch-sentence">
			<p className="font-ui text-[17px] font-[600] text-foreground" lang={lang?.code}>
				{target.lemma}
			</p>
			<p className="mt-1 font-prose text-sm text-ink-3" lang={lang?.code}>
				From the video: {target.line}
			</p>
			{reply && (
				<p className="mt-1 font-prose text-sm text-muted-foreground" data-testid="watch-sentence-meaning">
					{target.gloss ? `Meaning: ${target.gloss}` : "No meaning in the dictionary for this word."}
				</p>
			)}
			<form onSubmit={submit} className="mt-3 flex flex-col gap-2 sm:flex-row">
				<input
					value={text}
					onChange={(event) => setText(event.target.value)}
					disabled={accepted || busy}
					lang={lang?.code}
					autoComplete="off"
					spellCheck={false}
					maxLength={SENTENCE_MAX_CHARS}
					placeholder="Write a sentence"
					aria-label={`A sentence with ${target.lemma}`}
					className="q-field h-11 min-w-0 flex-1 rounded-lg px-4 font-ui text-[15px]"
					data-testid="watch-sentence-input"
				/>
				{!accepted && (
					<button
						type="submit"
						disabled={busy || !text.trim()}
						className={cn(PRIMARY, "h-11 px-5")}
						data-testid="watch-sentence-check"
					>
						{busy ? "Checking…" : "Check"}
					</button>
				)}
			</form>
			{!accepted && <DiacriticBar variant="keys" className="mt-2" />}
			{error && (
				<p className="mt-2 font-prose text-sm text-miss" role="alert">
					{error}
				</p>
			)}
			{reply && (
				<p className="mt-2 font-prose text-sm text-foreground" data-testid="watch-sentence-result">
					{reply.ok ? `Good.${reply.xp ? ` +${reply.xp} XP` : ""}` : `Not yet. ${reply.why}`}
					{!reply.ok && reply.corrected && reply.corrected !== text.trim() && (
						<>
							<br />
							Try: <span lang={lang?.code}>{reply.corrected}</span>
						</>
					)}
				</p>
			)}
		</li>
	);
}

function End({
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
			<h1 className="q-hello">{outcome?.rewatch ? "Watched again!" : "Watched!"}</h1>
			<p className="q-line dim mt-2" lang={lang?.code}>
				{video.title}
			</p>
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
