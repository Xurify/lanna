"use client";

/**
 * The lesson player (redesign): 12 quick reps, each answered
 * in a second or two, with instant color-and-sound feedback, a combo
 * meter, a progress bar and an end screen. Blitz mode is the same player
 * against a 60-second clock, choose-only, no feedback sheet.
 *
 * Everything here is local: the items come from /api/lesson (built from
 * the lexicon), grading is core/language.ts compareAnswer, and only the
 * finished lesson is posted back. The tutor is one click away on a miss
 * ("Why?"), never in the loop.
 */

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { LoaderCircleIcon, TimerIcon, XIcon, ZapIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { PRIMARY, SECONDARY } from "@/components/ui/learn-buttons";
import { useActiveTime } from "@/components/use-active-time";
import { prefetchSpeechQueue, speak, SpeechNotice, stopSpeaking, useActiveLanguage } from "@/components/speech";
import { sfx, warmSound } from "@/components/lesson/sound";
import { SoundControl } from "@/components/sound-control";
import { COLUMN, onFocusedControl, TaskFrame as Frame } from "@/components/task-frame";
import { startTutorChat, whyPrompt } from "@/components/lesson/tutor";
import { BridgesContext } from "@/components/lesson/bridges";
import { sketchStages } from "@/components/lesson/case-sketch";
import { enqueueLesson, flushOutbox, onSettled, type Recorded } from "@/components/lesson/outbox";
import { readOrigin } from "@/components/origin";
const LessonIntro = dynamic(() => import("@/components/lesson/lesson-intro").then((module) => module.LessonIntro), {
	ssr: false,
});
const MatchRound = dynamic(() => import("@/components/lesson/match-round").then((module) => module.MatchRound), {
	ssr: false,
});
const TableRound = dynamic(() => import("@/components/lesson/table-round").then((module) => module.TableRound), {
	ssr: false,
});
const PatternIntro = dynamic(() => import("@/components/lesson/pattern-intro").then((module) => module.PatternIntro), {
	ssr: false,
});
const WordIntro = dynamic(() => import("@/components/lesson/word-intro").then((module) => module.WordIntro), {
	ssr: false,
});
import {
	belongsToLayoutAccent,
	genderLabel,
	isVariantMatch,
	lessonScore,
	patternExamples,
	repXp,
	unitInfo,
	type AtlasGender,
	type FirstAnswer,
	type ItemKind,
	type LessonItem,
	type LessonFocus,
	type LessonPlan,
	type LessonScore,
	type RepVerdict,
	type UnitId,
	type UnitStage,
	lessonWords,
	MIN_SEND_MS,
	PATTERN_VERBS,
	type HelpStep,
} from "@/src/core";
import { fillStyle } from "@/components/ui/fill";
import { shake as shakeEl } from "@/components/motion";
import { type Mode, type Rep, LESSON_COLUMN } from "./lesson-shared";
import { EndScreen } from "./lesson-end-screen";
import { FeedbackSheet } from "./lesson-feedback-sheet";
import { hidesMeaning, RepView } from "./lesson-reps";
import { LessonTrail, ActionBar, LeaveDialog, statusLine } from "./lesson-chrome";

interface SavedLesson {
	plan: LessonPlan;
	index: number;
	reps: Rep[];
	current: Rep | null;
	combo: number;
	xp: number;
	miss: string | null;
	/** The first answer to the rep whose cue is showing (see Rep.first). */
	first?: FirstAnswer | null;
	peeked?: boolean;
	help?: HelpStep[];
	relearned: number;
	startedAt: number;
	from?: string;
}

/** Missed reps asked again at the end of a lesson, at most (successive
 *  relearning: a miss retrieved again before the session ends is what
 *  fixes it; docs/research/desirable-difficulties.md). */
const RELEARN_MAX = 4;

/** Kinds with no second try and no typed comeback: a word bank (the
 *  mistake is visible) and a meaning rep (input, not a form to produce). */
const NO_RETRY = new Set<ItemKind>(["build", "meaning"]);

const BLITZ_SECONDS = 60;
/** A word-cluster unit: a small set of words, each asked in several sentences. */
function teachesWords(unit: UnitId): boolean {
	const info = unitInfo(unit);
	return info.kind === "words" && info.repeat === true;
}

/** Fewer words than this make no match round and no word intro. */
const MATCH_MIN = 3;

export function LessonPlayer({
	unit,
	mode,
	gender,
	focus,
	stageOverride,
	warmup = false,
	initialPlan = null,
}: {
	unit?: UnitId;
	mode: Mode;
	gender?: AtlasGender;
	focus?: LessonFocus;
	stageOverride?: UnitStage;
	warmup?: boolean;
	initialPlan?: LessonPlan | null;
}) {
	const router = useRouter();
	const lang = useActiveLanguage();
	const tag = lang?.tag ?? "sk-SK";
	// The first plan renders with the page (server-built), so the first
	// question never swaps for another one after load.
	const [plan, setPlan] = useState<LessonPlan | null>(initialPlan);
	const [error, setError] = useState<string | null>(null);
	const [askingTutor, setAskingTutor] = useState(false);
	const [tutorError, setTutorError] = useState<string | null>(null);
	const [index, setIndex] = useState(0);
	const [reps, setReps] = useState<Rep[]>([]);
	const [current, setCurrent] = useState<Rep | null>(null);
	const [combo, setCombo] = useState(0);
	const [xp, setXp] = useState(0);
	const [floater, setFloater] = useState<{ key: number; text: string } | null>(null);
	// The lesson's own score, known the moment the last answer is in. The
	// server's answer (streak, goal, unit progress) lands behind it.
	const [score, setScore] = useState<LessonScore | null>(null);
	const [practiceMs, setPracticeMs] = useState<number | null>(null);
	const [recorded, setRecorded] = useState<Recorded | null>(null);
	const [saveFailed, setSaveFailed] = useState(false);
	const [retryingSave, setRetryingSave] = useState(false);
	// The lesson whose save the end screen is waiting on (a new lesson clears it).
	const pendingId = useRef<string | null>(null);
	const [left, setLeft] = useState(BLITZ_SECONDS);
	const [shake, setShake] = useState(0);
	// The first wrong answer on this rep: the learner gets a hint and one
	// more try before the answer is shown (a prompt, not a recast: classroom
	// studies found prompts at least as good, a design choice and not proven here).
	const [miss, setMiss] = useState<string | null>(null);
	// The first answer to this rep, held while the cue is showing: a miss
	// comes back right on the second try, and the first try is what counts
	// for the grammar atlas (src/core/first-try.ts).
	const [firstTry, setFirstTry] = useState<FirstAnswer | null>(null);
	const [help, setHelp] = useState<HelpStep[]>([]);
	const peeked = help.length > 0;
	// Whether the rep has an answer to check (drives the footer's Check).
	const [ready, setReady] = useState(false);
	const relearned = useRef(0);
	const returnsAtEnd = (it: LessonItem) => !it.again && !NO_RETRY.has(it.kind) && relearned.current < RELEARN_MAX;
	const repBox = useRef<HTMLDivElement>(null);
	// A miss shakes the rep without remounting it (the typed text stays).
	useEffect(() => {
		if (shake === 0) return;
		shakeEl(repBox.current);
	}, [shake]);
	const startedAt = useRef(Date.now());
	const shownAt = useRef(Date.now());
	const firstLatency = useRef<number | null>(null);
	// The day's minutes count active time, not the wall-clock `ms` (which the
	// lesson log keeps): the gaps between answers, each capped.
	const activeTime = useActiveTime(mode === "blitz" ? "blitz" : "lesson", "interactive");
	const finishing = useRef(false);
	const opensOnIntro = Boolean(
		unit &&
		mode === "lesson" &&
		!focus &&
		(sketchStages(unit).length > 0 || teachesWords(unit) || unit in PATTERN_VERBS),
	);
	const [introUp, setIntroUp] = useState(opensOnIntro);
	// The words a vocabulary lesson teaches: met before rep 1 on a new unit,
	// matched after the last rep.
	const words = useMemo(
		() => (plan && mode === "lesson" && !focus && teachesWords(plan.unit) ? lessonWords(plan) : []),
		[plan, mode, focus],
	);
	const unmetWords = useMemo(
		() => (plan?.unmet ? words.filter((w) => plan.unmet!.includes(w.slug)) : []),
		[plan, words],
	);
	const meetsWords = plan?.stage === "new" && unmetWords.length > 0;
	const showsPattern = plan?.stage === "new" && !!plan.patterns?.length;
	const [matching, setMatching] = useState<Rep[] | null>(null);

	// A lesson survives leaving the page (the tutor chat, Today, a reload):
	// its state is kept in this tab's sessionStorage until it is finished
	// or left on purpose (X, Escape). Blitz is a 60 s sprint and is not kept.
	const saveKey =
		mode !== "lesson"
			? null
			: focus
				? `lanna-lesson:${focus}`
				: unit
					? `lanna-lesson:${unit}${gender ? `:${gender}` : ""}${stageOverride ? `:${stageOverride}` : ""}${warmup ? ":warmup" : ""}`
					: null;
	const restoring = useRef(saveKey !== null);
	const leaveTarget = useRef(readOrigin());
	useEffect(() => {
		restoring.current = false;
		leaveTarget.current = readOrigin();
		if (!saveKey) return;
		try {
			const raw = sessionStorage.getItem(saveKey);
			if (!raw) return;
			const saved = JSON.parse(raw) as SavedLesson;
			if (!saved.plan || (saved.reps.length === 0 && saved.index === 0 && !saved.current)) return;
			setIntroUp(false);
			leaveTarget.current = saved.from ?? readOrigin();
			setPlan(saved.plan);
			setIndex(saved.index);
			setReps(saved.reps);
			setCurrent(saved.current);
			setCombo(saved.combo);
			setXp(saved.xp);
			setMiss(saved.miss);
			setFirstTry(saved.first ?? null);
			setHelp(saved.help ?? (saved.peeked ? ["translation"] : []));
			relearned.current = saved.relearned;
			startedAt.current = saved.startedAt;
		} catch {
			// storage blocked or stale: start fresh
		}
	}, [saveKey]);
	useEffect(() => {
		if (!saveKey || !plan || score || restoring.current) return;
		const saved: SavedLesson = {
			plan,
			index,
			reps,
			current,
			combo,
			xp,
			miss,
			first: firstTry,
			peeked,
			help,
			relearned: relearned.current,
			startedAt: startedAt.current,
			from: leaveTarget.current,
		};
		try {
			sessionStorage.setItem(saveKey, JSON.stringify(saved));
		} catch {
			// storage blocked: the lesson is not kept
		}
	}, [saveKey, plan, index, reps, current, combo, xp, miss, firstTry, peeked, help, score]);
	const forget = useCallback(() => {
		if (!saveKey) return;
		try {
			sessionStorage.removeItem(saveKey);
		} catch {
			// nothing kept
		}
	}, [saveKey]);
	// Leaving on purpose drops the lesson, so once anything is answered the
	// X and Escape ask first: one stray key should not cost five answers.
	const [leaving, setLeaving] = useState(false);
	const leave = useCallback(() => {
		forget();
		router.push(leaveTarget.current);
	}, [forget, router]);

	// Only the latest request may land: a slower earlier response must
	// never replace the plan on screen.
	const loadSeq = useRef(0);
	const load = useCallback(async () => {
		const seq = ++loadSeq.current;
		setPlan(null);
		setError(null);
		setAskingTutor(false);
		setTutorError(null);
		setIndex(0);
		setReps([]);
		setCurrent(null);
		setCombo(0);
		setXp(0);
		setScore(null);
		setMatching(null);
		setIntroUp(opensOnIntro);
		setPracticeMs(null);
		setRecorded(null);
		setSaveFailed(false);
		pendingId.current = null;
		setMiss(null);
		relearned.current = 0;
		setLeft(BLITZ_SECONDS);
		setFirstTry(null);
		setHelp([]);
		finishing.current = false;
		const loadFailureMessage = "Could not load this lesson right now. Check your connection and try again.";
		try {
			const response = await fetch(
				mode === "blitz"
					? "/api/lesson?mode=blitz"
					: focus
						? `/api/lesson?mode=${focus}`
						: `/api/lesson?unit=${unit}${gender ? `&gender=${gender}` : ""}${stageOverride ? `&stage=${stageOverride}` : ""}${warmup ? "&mode=warmup" : ""}`,
			);
			if (!response.ok) {
				if (seq === loadSeq.current) setError(loadFailureMessage);
				return;
			}
			const next = (await response.json()) as LessonPlan;
			if (seq !== loadSeq.current) return;
			if (next.items.length === 0) {
				setError(
					focus === "mixups"
						? "No mix-ups on record yet. When you give one word for another, the pair shows up here."
						: focus === "personal"
							? "No plan practice yet. Write your guide on Mistakes, and its practice shows up here."
							: "There are no sentences for this unit yet.",
				);
				return;
			}
			setPlan(next);
			startedAt.current = Date.now();
			activeTime.restart();
		} catch {
			if (seq === loadSeq.current) setError(loadFailureMessage);
		}
	}, [mode, unit, gender, focus, stageOverride, warmup, activeTime]);

	// Fetch on mount only when the server could not build the plan.
	const hadInitial = useRef(initialPlan !== null);
	useEffect(() => {
		if (hadInitial.current) return;
		void load();
	}, [load]);

	const item = plan?.items[index] ?? null;
	const total = plan?.items.length ?? 0;

	useEffect(() => {
		shownAt.current = Date.now();
		firstLatency.current = null;
	}, [index, item?.id]);
	const upcomingSentences = useMemo(() => {
		if (!plan) return [];
		return plan.items.slice(index, index + 4).map((upcomingItem) => upcomingItem.sentence);
	}, [plan, index]);
	useEffect(() => {
		if (lang && upcomingSentences.length > 0) prefetchSpeechQueue(upcomingSentences, lang.code);
		warmSound();
	}, [upcomingSentences, lang]);
	const done = !!score;

	const finish = useCallback(
		(all: Rep[], matchFollows = false) => {
			if (finishing.current || !plan) return;
			finishing.current = true;
			if (!matchFollows) sfx.done();
			const spentMs = activeTime.finish();
			if (matchFollows) activeTime.restart();
			setPracticeMs(spentMs);
			setScore(
				lessonScore(
					all.map((r) => ({ kind: r.item.kind, verdict: r.verdict, assisted: r.assisted === true })),
					mode,
				),
			);
			// Kept in the outbox before anything waits on the network: the lesson
			// survives a closed window, and the end screen fills in once it is recorded.
			const entry = enqueueLesson(lang?.code ?? "sk", {
				unit: plan.unit,
				mode,
				...(focus ? { focus } : {}),
				reps: all.map((r) => ({
					itemId: r.item.id,
					slug: r.item.slug,
					kind: r.item.kind,
					verdict: r.verdict,
					assisted: r.assisted === true,
					...(r.latencyMs !== undefined ? { latencyMs: r.latencyMs } : {}),
					// The answer before any cue: the server counts it as the first try.
					...(r.first ? { first: r.first } : {}),
					// Everything shown and answered, for the lesson log on disk.
					detail: {
						unit: r.item.unit,
						lemma: r.item.lemma,
						gloss: r.item.gloss,
						sentence: r.item.sentence,
						translation: r.item.translation,
						answer: r.item.answer,
						given: r.given,
						trigger: r.item.trigger,
						options: r.item.options,
						mixed: r.item.mixed === true,
						again: r.item.again === true,
						...(r.item.task ? { task: r.item.task.kind } : {}),
						latencyMs: r.latencyMs,
					},
				})),
				ms: Date.now() - startedAt.current,
				activeMs: spentMs,
				tz: new Date().getTimezoneOffset(),
			});
			forget();
			pendingId.current = entry.id;
			const off = onSettled(entry.id, (recorded) => {
				if (recorded) off();
				if (pendingId.current !== entry.id) return off();
				if (recorded) {
					setRecorded(recorded);
					setSaveFailed(false);
				} else setSaveFailed(true);
			});
			void flushOutbox(entry.lang);
		},
		[plan, mode, focus, lang, forget, activeTime],
	);

	// Blitz clock.
	useEffect(() => {
		if (mode !== "blitz" || !plan || done) return;
		const t = window.setInterval(() => {
			setLeft((s) => {
				if (s <= 1) {
					window.clearInterval(t);
					return 0;
				}
				if (s <= 6) sfx.tick();
				return s - 1;
			});
		}, 1000);
		return () => window.clearInterval(t);
	}, [mode, plan, done]);

	useEffect(() => {
		if (mode === "blitz" && left === 0 && plan && !done) void finish(reps);
	}, [left, mode, plan, done, finish, reps]);

	const grade = (given: string, verdict: RepVerdict, reveal = false) => {
		if (!item || current) return;
		// The first answer to this rep, before any cue. A second try (after a
		// miss) keeps the first one; a rep with a cue showing and no first
		// answer held has none to count.
		const first: FirstAnswer | undefined =
			firstTry ?? (miss === null ? { given, verdict, ...(peeked ? { peeked: true } : {}) } : undefined);
		const elapsed = Math.max(0, Date.now() - shownAt.current);
		if (firstLatency.current === null) firstLatency.current = elapsed;
		const latencyMs = firstLatency.current;
		// "I don't know" (reveal) skips the cue and the second try: the answer
		// shows at once, the rep counts as a miss and comes back at the end.
		if (
			mode === "lesson" &&
			verdict === "wrong" &&
			miss === null &&
			!NO_RETRY.has(item.kind) &&
			!item.task &&
			!reveal
		) {
			setMiss(given);
			setFirstTry(first ?? null);
			setCombo(0);
			sfx.wrong();
			setShake((s) => s + 1);
			return;
		}
		const isVariant = verdict === "exact" && isVariantMatch(item.answer, given, tag, item.alternatives);
		const assisted = mode === "lesson" && (miss !== null || peeked) && verdict !== "wrong";
		const rep: Rep = {
			item,
			given,
			verdict,
			assisted,
			...(isVariant ? { variant: true } : {}),
			...(first ? { first } : {}),
			latencyMs,
		};
		const nextCombo = verdict === "wrong" ? 0 : combo + 1;
		const gained = repXp(item.kind, verdict, nextCombo, assisted);
		setCombo(nextCombo);
		setXp((x) => x + gained);
		if (gained > 0) setFloater({ key: Date.now(), text: `+${gained}` });
		if (verdict === "exact") sfx.right(nextCombo);
		else if (verdict === "accents") sfx.almost();
		else {
			sfx.wrong();
			setShake((s) => s + 1);
		}
		if (mode === "blitz") {
			const all = [...reps, rep];
			setReps(all);
			setCurrent(rep);
			window.setTimeout(
				() => {
					setCurrent(null);
					if (index + 1 >= total) void finish(all);
					else setIndex((i) => i + 1);
				},
				verdict === "wrong" ? 650 : 280,
			);
			return;
		}
		setCurrent(rep);
		if (item.kind !== "listen") void speak(item.sentence).catch(() => {});
	};

	const giveUp = () => grade("", "wrong", true);

	const advance = () => {
		if (!current || !plan) return;
		const all = [...reps, current];
		setReps(all);
		setCurrent(null);
		setMiss(null);
		setFirstTry(null);
		setHelp([]);
		setAskingTutor(false);
		setTutorError(null);
		// A miss comes back once at the end, typed (successive relearning:
		// a retrieval that succeeds after a failure is what fixes the form).
		let nextTotal = total;
		const it = current.item;
		if ((current.verdict === "wrong" || current.assisted) && returnsAtEnd(it)) {
			relearned.current++;
			const again: LessonItem = {
				...it,
				id: `${it.id}~again`,
				kind: "type",
				again: true,
				options: undefined,
			};
			setPlan({ ...plan, items: [...plan.items, again] });
			nextTotal++;
		}
		if (index + 1 < nextTotal) setIndex((i) => i + 1);
		else {
			const matchFollows = words.length >= MATCH_MIN || !!plan.patterns?.length;
			void finish(all, matchFollows);
			if (matchFollows) setMatching(all);
		}
	};

	const endMatch = () => {
		sfx.done();
		const ms = activeTime.finish();
		setPracticeMs((before) => (before ?? 0) + ms);
		if (ms >= MIN_SEND_MS)
			void fetch("/api/progress/time", {
				method: "POST",
				headers: { "content-type": "application/json" },
				body: JSON.stringify({ activity: "lesson", ms, tz: new Date().getTimezoneOffset() }),
			}).catch(() => {});
		setMatching(null);
	};

	const why = async () => {
		if (!current || askingTutor) return;
		setAskingTutor(true);
		setTutorError(null);
		try {
			// The same sentence asked before reopens that chat (data/profiles/
			// <language>/lessons/why-index.json) instead of paying for a new one.
			await startTutorChat(router, {
				title: `Why ${current.item.answer}?`,
				prompt: whyPrompt({
					sentence: current.item.sentence,
					answer: current.item.answer,
					given: current.given,
					lemma: current.item.lemma,
				}),
				reuse: {
					sentence: current.item.sentence,
					answer: current.item.answer,
					lemma: current.item.lemma,
					given: current.given,
				},
			});
		} catch {
			setTutorError("Could not open the tutor.");
			setAskingTutor(false);
		}
	};

	const answered = reps.length + (current ? 1 : 0);
	const askLeave = () => {
		if (mode === "lesson" && !done && (answered > 0 || miss !== null)) setLeaving(true);
		else leave();
	};

	// Enter continues from the feedback sheet; Escape leaves.
	useEffect(() => {
		const onKey = (event: KeyboardEvent) => {
			if (belongsToLayoutAccent(event)) return;
			if (event.key === "Escape") {
				askLeave();
				return;
			}
			if (mode === "lesson" && current && event.key === "Enter" && !onFocusedControl(event)) {
				event.preventDefault();
				advance();
			}
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	});

	useEffect(() => () => stopSpeaking(), []);

	// While the leave question is up, it owns the keyboard: the rep's own
	// keys (1–4, Backspace, Enter) must not answer behind it. Capture on
	// window runs before every other listener; Enter still clicks the
	// focused button because only propagation stops, not the default.
	useEffect(() => {
		if (!leaving) return;
		const onKey = (e: KeyboardEvent) => {
			e.stopImmediatePropagation();
			if (e.key === "Escape") setLeaving(false);
		};
		window.addEventListener("keydown", onKey, true);
		return () => window.removeEventListener("keydown", onKey, true);
	}, [leaving]);

	if (error) {
		return (
			<Frame>
				<div className="m-auto max-w-md text-center">
					<p className="font-prose text-lg text-foreground">{error}</p>
					<div className="mt-6 flex justify-center gap-2">
						<button type="button" onClick={() => void load()} className={PRIMARY}>
							Try again
						</button>
						<Link href="/" className={SECONDARY}>
							Back to Today
						</Link>
					</div>
				</div>
			</Frame>
		);
	}

	if (!plan || !item) {
		return (
			<Frame>
				<div className="m-auto flex items-center gap-3 text-ink-3" data-testid="lesson-loading">
					<LoaderCircleIcon className="size-5 animate-spin" strokeWidth={1.6} />
					<span className="font-prose">Picking your sentences…</span>
				</div>
			</Frame>
		);
	}

	// The learn-first intro: the teach step before rep 1. It owns the frame
	// until Start practicing; leaving from here drops nothing, so no ask.
	if (introUp && plan && (meetsWords || showsPattern || sketchStages(plan.unit).length > 0)) {
		return (
			<BridgesContext.Provider value={plan.bridges ?? ["et"]}>
				<Frame strip={false}>
					<div className="lanna-drag lanna-wco-gutter shrink-0 select-none">
						<div className={cn(COLUMN, "flex h-16 items-center pt-2")}>
							<button
								type="button"
								aria-label="Leave"
								onClick={leave}
								className="-ml-1.5 pointer-coarse:-ml-3 rounded-lg p-1.5 pointer-coarse:p-3 text-ink-3 transition-colors hover:bg-well hover:text-ink-2"
							>
								<XIcon className="size-5" strokeWidth={1.6} />
							</button>
						</div>
					</div>
					<div className="flex flex-1 flex-col overflow-y-auto pb-8 pt-[2vh]" data-testid="lesson-intro">
						{showsPattern ? (
							<PatternIntro plan={plan} patterns={plan.patterns!} onStart={() => setIntroUp(false)} />
						) : meetsWords ? (
							<WordIntro plan={plan} words={unmetWords} onStart={() => setIntroUp(false)} />
						) : (
							<LessonIntro plan={plan} onStart={() => setIntroUp(false)} />
						)}
					</div>
				</Frame>
			</BridgesContext.Provider>
		);
	}

	// The lesson is recorded before its closing round, so leaving it loses nothing.
	if (matching) {
		return (
			<Frame strip={false}>
				<div className="lanna-drag lanna-wco-gutter shrink-0 select-none">
					<div className={cn(LESSON_COLUMN, "flex h-16 items-center gap-4 pt-2")}>
						<LessonTrail reps={matching} index={matching.length} total={matching.length} answered={false} />
					</div>
				</div>
				<div className="flex flex-1 flex-col overflow-y-auto pb-8 pt-[4vh]">
					{plan.patterns?.[0] ? (
						<TableRound unit={plan.unit} pattern={plan.patterns[0]} onDone={endMatch} />
					) : (
						<MatchRound unit={plan.unit} words={words} seed={matching.length} onDone={endMatch} />
					)}
				</div>
			</Frame>
		);
	}

	if (score) {
		return (
			<Frame>
				<EndScreen
					mode={mode}
					focus={focus}
					unit={plan.unit}
					stage={plan.stage}
					warmup={warmup}
					reps={reps}
					score={score}
					practiceMs={practiceMs}
					recorded={recorded}
					failed={saveFailed}
					onAgain={() => void load()}
					onNext={(u) =>
						u === plan.unit && !warmup
							? void load()
							: router.push(`/lesson?unit=${u}${gender ? `&gender=${gender}` : ""}`)
					}
					retrying={retryingSave}
					onRetrySave={() => {
						setRetryingSave(true);
						void flushOutbox(lang?.code ?? "sk").finally(() => setRetryingSave(false));
					}}
				/>
			</Frame>
		);
	}

	const progress = mode === "blitz" ? left / BLITZ_SECONDS : (index + (current ? 1 : 0)) / total;
	const comesBack =
		!!current &&
		(current.verdict === "wrong" || !!current.assisted) &&
		returnsAtEnd(current.item) &&
		!current.item.task;
	const examples = patternExamples(plan.items, current?.item);
	const status = statusLine(current, miss);

	return (
		<BridgesContext.Provider value={plan.bridges ?? ["et"]}>
			<Frame strip={false}>
				{/* Top bar: exit · progress · combo · sound. The whole band drags the
			    window (its buttons carve themselves out, app/globals.css). */}
				<div className="lanna-drag lanna-wco-gutter shrink-0 select-none">
					<div className={cn(LESSON_COLUMN, "flex h-16 items-center gap-4 pt-2")}>
						<button
							type="button"
							aria-label="Leave the lesson"
							onClick={askLeave}
							data-testid="lesson-leave"
							className="-ml-1.5 pointer-coarse:-ml-3 rounded-lg p-1.5 pointer-coarse:p-3 text-ink-3 transition-colors hover:bg-well hover:text-ink-2"
						>
							<XIcon className="size-5" strokeWidth={1.6} />
						</button>
						{mode === "blitz" ? (
							<div
								role="progressbar"
								aria-valuemin={0}
								aria-valuemax={100}
								aria-valuenow={Math.round(progress * 100)}
								className="relative h-1 flex-1 overflow-hidden rounded-full bg-well-2"
								aria-label={`${left} seconds left`}
							>
								<div
									className={cn("lanna-fill rounded-full", left <= 10 ? "bg-miss" : "bg-teal")}
									style={{ ...fillStyle(Math.max(0.03, progress)), transitionDuration: "160ms" }}
								/>
							</div>
						) : (
							<LessonTrail reps={reps} index={index} total={total} answered={!!current} />
						)}
						{mode === "blitz" && (
							<span
								className={cn(
									"flex items-center gap-1 font-ui text-[13px] font-[550] tabular-nums",
									left <= 10 ? "text-miss" : "text-ink-2",
								)}
							>
								<TimerIcon className="size-4" strokeWidth={1.6} />
								{left}s
							</span>
						)}
						<div
							className={cn(
								"relative flex min-w-12 items-center gap-1 font-ui text-[13px] font-[550] tabular-nums",
								combo >= 3 ? "text-teal-2" : "text-ink-3",
							)}
							data-testid="combo"
							title="Right in a row"
						>
							<ZapIcon className={cn("size-4", combo >= 3 && "fill-teal")} strokeWidth={1.6} aria-hidden="true" />
							{combo}
							<span className="sr-only"> right in a row</span>
							{floater && (
								<span
									key={floater.key}
									aria-hidden="true"
									className="lanna-float-up pointer-events-none absolute left-7 top-5 font-ui text-xs font-[550] text-teal-2"
								>
									{floater.text}
								</span>
							)}
						</div>
						<SoundControl className="-mr-1.5" />
					</div>
				</div>

				{/* The rep */}
				<div className="flex flex-1 flex-col overflow-y-auto pb-8 pt-[4vh]">
					<div key={`${item.id}-${index}`} ref={repBox} className={cn(LESSON_COLUMN, "lanna-rise")}>
						<RepView
							key={`${item.id}-${index}`}
							item={item}
							tag={tag}
							locked={!!current}
							result={current}
							miss={miss}
							hidesMeaning={mode === "lesson" && hidesMeaning(plan.stage, item)}
							help={help}
							helps={mode === "lesson"}
							canReturn={returnsAtEnd(item)}
							onHelp={(step) => setHelp((h) => (h.includes(step) ? h : [...h, step]))}
							onGrade={grade}
							onReady={setReady}
							place={mode === "blitz" ? undefined : `${index + 1} of ${total}`}
							eyebrow={
								mode === "blitz"
									? `Blitz · ${reps.filter((r) => r.verdict !== "wrong").length} right`
									: focus === "mixups"
										? "Mix-ups"
										: focus === "personal"
											? "Your plan"
											: plan.gender
												? `${unitInfo(item.unit).title} · ${genderLabel(plan.gender)}`
												: unitInfo(item.unit).title
							}
						/>
						<SpeechNotice className="mt-3" />
					</div>
				</div>

				{/* One bar at the bottom, always in the same place: Check before the
			    answer, the verdict and Continue after it (lessons only — blitz
			    flashes and moves on). */}
				{mode === "lesson" && current ? (
					<FeedbackSheet
						rep={current}
						tag={tag}
						onContinue={advance}
						onAskTutor={() => void why()}
						askingTutor={askingTutor}
						tutorError={tutorError}
						last={index + 1 >= total}
						comesBack={comesBack}
						examples={examples}
					/>
				) : (
					<ActionBar
						kind={miss !== null && item.kind === "choose" ? "type" : item.kind}
						options={item.options?.length ?? 0}
						ready={ready}
						blitz={mode === "blitz"}
						onDontKnow={giveUp}
					/>
				)}
				<p role="status" className="sr-only" data-testid="lesson-status">
					{status}
				</p>
				{leaving && <LeaveDialog answered={answered} total={total} onStay={() => setLeaving(false)} onLeave={leave} />}
			</Frame>
		</BridgesContext.Provider>
	);
}
