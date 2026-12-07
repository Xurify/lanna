"use client";

/**
 * The reader (2026-10-28) — the Read task's screen. One
 * episode of a graded story at the learner's level: the text in large
 * Slovak type, every word tappable for its dictionary form and meaning,
 * every sentence with its own play button and a Play all that reads the
 * episode aloud sentence by sentence, a translation a tap away, then a
 * short comprehension check and an end screen that names the new words
 * and the words looked up (both now in the review deck).
 *
 * The story comes from /api/read (src/server/reading.ts): the newest
 * unread episode, or a new one written on the cheap model slot and kept
 * on disk. Nothing here calls a model directly; the only paid step is
 * writing a new episode, and the screen says so before it does.
 *
 * Full screen like a lesson (a focus mode; Escape leaves). The research
 * behind the design is in src/core/reading.ts.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { LoaderCircleIcon, SparklesIcon } from "lucide-react";
import { EmptyState } from "@/components/quiet/empty-state";
import { cn } from "@/lib/utils";
import { useActiveTime } from "@/components/use-active-time";
import { useActiveLanguage } from "@/components/speech";
import { sfx } from "@/components/lesson/sound";
import { Check } from "@/components/reading/check";
import {
	AddReadingDialog,
	EMPTY_READING_DRAFT,
	linksIn,
	type ReadingDraft,
} from "@/components/reading/add-reading-dialog";
import { genreInfo, gradeAnswers, readXp, type ReadingState, type StoryRecord, type WritingProgress } from "@/src/core";
import { keepSession, onSessionSaved, RefusedError, sendSession, type PendingSession } from "@/components/session-save";
import { ACTIVE_JOB_FALLBACK_MS, useServerPushSync } from "@/components/server-events";
import { type Outcome, COLUMN, Frame, TopBar } from "./reader-shared";
import { Text } from "./reader-text";
import { End, nextPartStoryId } from "./reader-end";
import { Shelf } from "./reader-shelf";

type Stage = "writing" | "reading" | "questions" | "end" | "shelf" | "error";

export function Reader({ initial, initialStory }: { initial: ReadingState | null; initialStory?: StoryRecord | null }) {
	const lang = useActiveLanguage();
	const router = useRouter();
	const [state, setState] = useState<ReadingState | null>(initial);
	const [story, setStory] = useState<StoryRecord | null>(initialStory ?? initial?.current ?? null);
	const [stage, setStage] = useState<Stage>(initialStory ? "reading" : "shelf");
	const [adding, setAdding] = useState<{
		draft: ReadingDraft;
		error: string | null;
	} | null>(null);
	const [waitingForOwnText, setWaitingForOwnText] = useState(false);
	const [linksBeingRead, setLinksBeingRead] = useState(0);
	const [askingTopic, setAskingTopic] = useState(false);
	const [removeError, setRemoveError] = useState<string | null>(null);
	const [error, setError] = useState<string | null>(null);
	const stageRef = useRef(stage);
	stageRef.current = stage;
	const openedFromShelfRef = useRef(false);
	const [tapped, setTapped] = useState<string[]>([]);
	const [answers, setAnswers] = useState<number[]>([]);
	const [outcome, setOutcome] = useState<Outcome | null>(null);
	const [practiceMs, setPracticeMs] = useState<number | null>(null);
	const [saving, setSaving] = useState(false);
	const [saveFailed, setSaveFailed] = useState(false);
	const [saveRefused, setSaveRefused] = useState(false);
	const lastSave = useRef<PendingSession | null>(null);
	const startedAt = useRef(Date.now());
	// Reading is mostly not clicking: the day's minutes count the time this
	// tab is visible and focused while an episode is being read or its
	// questions answered (`ms` stays the wall-clock).
	const activeTime = useActiveTime("read", "passive", {
		active: stage === "reading" || stage === "questions",
	});

	const loadControllerRef = useRef<AbortController | null>(null);
	const load = useCallback(async () => {
		loadControllerRef.current?.abort();
		const controller = new AbortController();
		loadControllerRef.current = controller;
		try {
			const response = await fetch(`/api/read?tz=${new Date().getTimezoneOffset()}`, { signal: controller.signal });
			if (response.ok && !controller.signal.aborted) setState((await response.json()) as ReadingState);
		} catch {
			// Keep existing state on abort or offline blip.
		}
	}, []);
	useEffect(() => () => loadControllerRef.current?.abort(), []);

	const goToShelf = useCallback(() => {
		openedFromShelfRef.current = false;
		setStage("shelf");
	}, []);

	const lastRequest = useRef<
		| { action: "next" | "write"; topic?: string }
		| { action: "part"; sourceId: string; part: number }
		| { action: "open"; storyId: string }
	>({ action: "next" });

	const requestStory = useCallback(
		async (action: "next" | "write", topic?: string) => {
			if (stageRef.current === "shelf") openedFromShelfRef.current = true;
			lastRequest.current = { action, topic };
			setAskingTopic(false);
			setWaitingForOwnText(false);
			setStage("writing");
			setError(null);
			try {
				const response = await fetch("/api/read", {
					method: "POST",
					headers: { "content-type": "application/json" },
					body: JSON.stringify({ action, ...(topic ? { topic } : {}) }),
				});
				const body = (await response.json().catch(() => ({}))) as StoryRecord | { message?: string };
				if (!response.ok || !("sentences" in body)) {
					throw new Error(
						"message" in body && typeof body.message === "string" && body.message
							? body.message
							: "Could not load this story. Try again.",
					);
				}
				setStory(body);
				setTapped([]);
				setAnswers([]);
				setOutcome(null);
				startedAt.current = Date.now();
				activeTime.restart();
				setStage("reading");
				void load();
			} catch (caughtError) {
				setError(
					caughtError instanceof Error && caughtError.message
						? caughtError.message
						: "Could not load this story. Try again.",
				);
				setStage("error");
			}
		},
		[load, activeTime],
	);

	const next = useCallback(() => requestStory("next"), [requestStory]);
	const write = useCallback((topic?: string) => requestStory("write", topic), [requestStory]);

	useEffect(() => {
		void load();
	}, [load]);

	const firstPartsBeingWritten = stage === "shelf" && (state?.sources ?? []).some((source) => source.preparing);
	useServerPushSync("reading-changed", () => void load(), {
		active: firstPartsBeingWritten,
		debounceMs: 250,
		fallbackMs: ACTIVE_JOB_FALLBACK_MS,
		resyncWhenIdle: stage === "shelf",
	});

	const open = (id: string) => {
		if (stageRef.current === "shelf") openedFromShelfRef.current = true;
		lastRequest.current = { action: "open", storyId: id };
		setWaitingForOwnText(false);
		setError(null);
		void fetch(`/api/read?id=${encodeURIComponent(id)}`)
			.then(async (response) => {
				const body = (await response.json().catch(() => ({}))) as StoryRecord & { message?: string };
				if (!response.ok || !("sentences" in body)) {
					throw new Error(
						typeof body?.message === "string" && body.message ? body.message : "Could not open this story. Try again.",
					);
				}
				return body;
			})
			.then((loadedStory) => {
				setStory(loadedStory);
				setTapped([]);
				setAnswers([]);
				setOutcome(null);
				startedAt.current = Date.now();
				activeTime.restart();
				setStage("reading");
			})
			.catch((caughtError: unknown) => {
				setError(
					caughtError instanceof Error && caughtError.message
						? caughtError.message
						: "Could not open this story. Try again.",
				);
				setStage("error");
			});
	};

	const show = (opened: StoryRecord) => {
		setStory(opened);
		setTapped([]);
		setAnswers([]);
		setOutcome(null);
		startedAt.current = Date.now();
		activeTime.restart();
		setStage("reading");
		void load();
	};

	const postRead = async <T,>(body: Record<string, unknown>): Promise<T> => {
		const response = await fetch("/api/read", {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify(body),
		});
		const answer = (await response.json().catch(() => ({}))) as T & {
			message?: string;
		};
		if (!response.ok) {
			throw new Error(
				typeof answer.message === "string" && answer.message
					? answer.message
					: "Could not reach the library. Try again.",
			);
		}
		return answer;
	};

	const openPart = (sourceId: string, part: number, storyId?: string) => {
		if (storyId) return open(storyId);
		if (stageRef.current === "shelf") openedFromShelfRef.current = true;
		lastRequest.current = { action: "part", sourceId, part };
		setWaitingForOwnText(true);
		setStage("writing");
		setError(null);
		postRead<StoryRecord>({ action: "part", sourceId, part })
			.then(show)
			.catch((caughtError: unknown) => {
				setError(
					caughtError instanceof Error && caughtError.message
						? caughtError.message
						: "Could not load this part. Try again.",
				);
				setStage("error");
			});
	};

	const importLinks = (links: string[], draft: ReadingDraft) => {
		setLinksBeingRead(links.length);
		postRead<{
			added: number;
			failed: Array<{ url: string; message: string }>;
		}>({
			action: "import",
			urls: links,
			difficulty: draft.difficulty,
		})
			.then(({ added, failed }) => {
				if (failed.length === 0) return;
				const one = failed.length === 1;
				const could =
					added === 0
						? "None of these could be read"
						: `${added} added. ${one ? "This one" : `These ${failed.length}`} could not be read`;
				setAdding({
					draft: { ...draft, value: failed.map((f) => f.url).join("\n") },
					error: `${could}. Open ${one ? "the page and paste its text" : "each page and paste its text, one at a time,"} instead.`,
				});
			})
			.catch((err: Error) => setAdding({ draft, error: err.message }))
			.finally(() => {
				setLinksBeingRead(0);
				void load();
			});
	};

	const importText = (draft: ReadingDraft) => {
		setAdding(null);
		const links = linksIn(draft.value);
		if (links.length > 1) return importLinks(links, draft);
		if (stageRef.current === "shelf") openedFromShelfRef.current = true;
		setWaitingForOwnText(true);
		setStage("writing");
		const value = draft.value.trim();
		postRead<{ story: StoryRecord }>({
			action: "import",
			difficulty: draft.difficulty,
			...(links.length === 1 ? { url: links[0] } : { text: value, title: draft.title }),
		})
			.then((imported) => show(imported.story))
			.catch((err: Error) => {
				goToShelf();
				setAdding({ draft, error: err.message });
			});
	};

	const removeText = (sourceId: string) => {
		setRemoveError(null);
		void postRead({ action: "remove-source", sourceId })
			.then(() => load())
			.catch((caughtError: unknown) => {
				setRemoveError(
					caughtError instanceof Error && caughtError.message
						? caughtError.message
						: "Could not remove this text. Try again.",
				);
			});
	};

	const tryAgain = () => {
		const last = lastRequest.current;
		if (last.action === "part") openPart(last.sourceId, last.part);
		else if (last.action === "open") open(last.storyId);
		else void requestStory(last.action, last.topic);
	};

	const finish = useCallback(
		async (all: number[]) => {
			if (!story || saving) return;
			setSaving(true);
			setSaveFailed(false);
			setSaveRefused(false);
			setStage("end");
			sfx.done();
			const activeMs = activeTime.finish();
			setPracticeMs(activeMs);
			try {
				lastSave.current = keepSession(lang?.code ?? "sk", "/api/read", {
					action: "finish",
					storyId: story.id,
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
				const g = gradeAnswers(story.questions, all);
				setOutcome({
					xp: readXp(story.sentences.length, g.correct, false),
					...g,
					queued: [],
					reread: false,
				});
			} finally {
				setSaving(false);
			}
		},
		[story, saving, tapped, load, activeTime, lang],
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
				event.defaultPrevented ||
				event.key !== "Escape" ||
				document.querySelector("[data-word-popover]") ||
				document.querySelector("[role=dialog]")
			)
				return;
			if (stageRef.current === "shelf") {
				if (askingTopic) {
					event.preventDefault();
					setAskingTopic(false);
					return;
				}
				router.push("/");
				return;
			}
			if (openedFromShelfRef.current) {
				event.preventDefault();
				goToShelf();
				return;
			}
			router.push("/");
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, [router, askingTopic, goToShelf]);

	const onTap = (slugOrText: string) => setTapped((t) => (t.includes(slugOrText) ? t : [...t, slugOrText]));

	if (stage === "writing") return <Writing initial={state?.generating ?? null} ownText={waitingForOwnText} />;

	if (stage === "error") {
		return (
			<Frame>
				<div className={cn(COLUMN, "pt-[8vh]")}>
					<EmptyState
						testid="read-error"
						title={
							lastRequest.current.action === "open"
								? "This story could not be opened"
								: waitingForOwnText
									? "This part could not be written"
									: "The episode could not be written"
						}
						action={
							<button type="button" onClick={tryAgain} className="q-btn primary">
								Try again
							</button>
						}
						secondary={
							<button type="button" onClick={goToShelf} className="q-btn ghost">
								Back to the library
							</button>
						}
					>
						<p>{error ?? "Something went wrong."}</p>
						<p>
							{waitingForOwnText
								? "The parts already written are still in the library."
								: "Episodes you have already read are still in the library."}
						</p>
					</EmptyState>
				</div>
			</Frame>
		);
	}

	if (stage === "shelf" || !story) {
		return (
			<Frame>
				<Shelf
					state={state}
					linksBeingRead={linksBeingRead}
					askingTopic={askingTopic}
					onAskingTopic={setAskingTopic}
					removeError={removeError}
					onOpen={open}
					onWrite={(topic) => void write(topic)}
					onAdd={() => setAdding({ draft: EMPTY_READING_DRAFT, error: null })}
					onOpenPart={openPart}
					onRemoveSource={removeText}
				/>
				{adding && (
					<AddReadingDialog
						initial={adding.draft}
						error={adding.error}
						onClose={() => setAdding(null)}
						onSubmit={importText}
					/>
				)}
			</Frame>
		);
	}

	if (stage === "questions") {
		return (
			<Frame strip={false}>
				<TopBar
					story={story}
					step={`Question ${Math.min(answers.length + 1, story.questions.length)} of ${story.questions.length}`}
					progress={story.questions.length ? answers.length / story.questions.length : 1}
				/>
				<Check
					questions={story.questions}
					answers={answers}
					onAnswer={(i) => {
						const all = [...answers, i];
						setAnswers(all);
						if (all.length >= story.questions.length) void finish(all);
					}}
				/>
			</Frame>
		);
	}

	if (stage === "end") {
		return (
			<Frame>
				<End
					story={story}
					tapped={tapped}
					answers={answers}
					outcome={outcome}
					practiceMs={practiceMs}
					saving={saving}
					failed={saveFailed}
					refused={saveRefused}
					onRetrySave={() => void retrySave()}
					onAgain={() => open(story.id)}
					onNext={() => void next()}
					onOpenPart={openPart}
					nextPartStoryId={nextPartStoryId(state, story)}
					onShelf={goToShelf}
					canWrite={state?.canWrite ?? true}
					unreadLeft={(state?.library ?? []).some((s) => s.reads === 0 && s.id !== story.id)}
				/>
			</Frame>
		);
	}

	return (
		<Frame strip={false}>
			<Text
				story={story}
				tapped={tapped}
				onTap={onTap}
				onDone={() => (story.questions.length ? setStage("questions") : void finish([]))}
				onLibrary={() => {
					if (new URLSearchParams(window.location.search).has("id")) router.push("/read");
					else goToShelf();
				}}
			/>
		</Frame>
	);
}

// ─── Writing ────────────────────────────────────────────────────────────────

function Writing({ initial, ownText }: { initial: WritingProgress | null; ownText: boolean }) {
	const lang = useActiveLanguage();
	const [progress, setProgress] = useState<WritingProgress | null>(initial);
	const controllerRef = useRef<AbortController | null>(null);
	const tick = useCallback(async () => {
		controllerRef.current?.abort();
		const controller = new AbortController();
		controllerRef.current = controller;
		try {
			const response = await fetch("/api/read?progress", { signal: controller.signal });
			if (response.ok && !controller.signal.aborted) {
				const body = (await response.json()) as {
					generating: WritingProgress | null;
				};
				if (body.generating) setProgress(body.generating);
			}
		} catch {
			// Next push or fallback retries.
		}
	}, []);

	useEffect(() => {
		void tick();
		return () => controllerRef.current?.abort();
	}, [tick]);

	useServerPushSync("reading-changed", () => void tick(), {
		active: true,
		debounceMs: 150,
		fallbackMs: ACTIVE_JOB_FALLBACK_MS,
		resyncWhenIdle: true,
	});
	const mine = !ownText || !!progress?.title;
	const heading =
		progress?.title && ownText
			? `Writing “${progress.title}” for you…`
			: ownText
				? "Getting your text ready…"
				: `Writing ${progress ? (progress.topic ? `“${progress.topic}”` : progress.genre === "robo" ? "the next episode" : `a new story: ${genreInfo(progress.genre).label}`) : "your next story"}…`;
	const lines = mine ? (progress?.sentences ?? []) : [];
	return (
		<Frame>
			<div className="flex flex-1 flex-col overflow-y-auto pb-10 pt-[6vh]">
				<div className={cn(COLUMN, lines.length === 0 && "m-auto max-w-md text-center")} data-testid="read-writing">
					<div className={cn("flex items-center gap-4", lines.length === 0 && "flex-col")}>
						<div className="flex size-14 shrink-0 items-center justify-center rounded-full bg-teal-wash text-teal-2">
							<SparklesIcon className="size-7 lanna-flicker" />
						</div>
						<div>
							<h1 className="font-ui text-2xl font-[600] text-foreground">{heading}</h1>
							<p className="mt-1 font-prose text-base text-muted-foreground">
								{ownText
									? "Kept in your library, so it is written once."
									: `${progress ? `${progress.level} · from the words you know` : "At your level, from the words you know"} · kept in your library, so it is written once.`}
							</p>
						</div>
					</div>
					{lines.length > 0 ? (
						<div className="mt-8 flex flex-col gap-4" aria-live="polite">
							{lines.map((line, i) => (
								<p
									key={i}
									className="lanna-rise font-prose text-[1.65rem] leading-[1.6] text-foreground"
									lang={lang?.code}
								>
									{line}
								</p>
							))}
							<p className="mt-2 flex items-center gap-2 font-ui text-sm text-muted-foreground">
								<LoaderCircleIcon className="size-4 animate-spin" />
								Still writing: the rest, the meanings and the questions
							</p>
						</div>
					) : (
						<p className="mt-6 flex items-center justify-center gap-2 font-ui text-sm text-muted-foreground">
							<LoaderCircleIcon className="size-4 animate-spin" />
							This takes about a minute. {ownText ? "The part" : "The episode"} opens when it is written.
						</p>
					)}
				</div>
			</div>
		</Frame>
	);
}
