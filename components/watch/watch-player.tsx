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
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useActivity } from "@/components/activity-dock";
import { useNotifyHub } from "@/components/server-events";
import { EmptyState, AddKeyButton } from "@/components/quiet/empty-state";
import { useActiveTime } from "@/components/use-active-time";
import { switchLanguage } from "@/components/switch-language";
import { useActiveLanguage } from "@/components/speech";
import { sfx } from "@/components/lesson/sound";
import { readOrigin } from "@/components/origin";
const Check = dynamic(() => import("@/components/reading/check").then((module) => module.Check), {
	ssr: false,
});
import {
	GAP_CAP_MS,
	isTikTokId,
	LINE_DECISION_CAP_MS,
	type TargetLadderView,
	parseVideoUrl,
	PREPARE_STAGE_LINE,
	watchClockOn,
	watchXp,
	type SegmentStat,
	type VideoRecord,
	type WatchMode,
	type WatchState,
} from "@/src/core";
import { Shelf, type ShelfTab } from "@/components/watch/shelf";
import { forgetWatchCaches } from "@/components/watch/caches";
import { useDiscover } from "@/components/watch/use-discover";
import { useServerValue } from "@/components/use-server-value";
import { videoUrl, type DiscoverStateView, type FragmentRange } from "@/src/core";
import { keepSession, onSessionSaved, RefusedError, sendSession, type PendingSession } from "@/components/session-save";
import { type Outcome, Frame, TopBar } from "./watch-shared";
import { type RegenKind, Preview } from "./watch-preview";
import { Screen } from "./watch-screen";
import { End } from "./watch-end";

type Stage = "shelf" | "preview" | "watch" | "questions" | "end" | "error";

const FROM_SHELF = "lannaWatchFromShelf";

interface PrepareError {
	message: string;
	noCaptions?: boolean;
	canTranscribe?: boolean;
	meta?: { title: string; channel?: string; durationSec: number } | null;
	/** Another of the learner's languages the video is spoken in. */
	elsewhere?: { profile: string; english: string } | null;
}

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
