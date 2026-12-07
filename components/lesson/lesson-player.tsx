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
import { useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
	BookmarkCheckIcon,
	BookmarkIcon,
	BrainIcon,
	ChartColumnIcon,
	ChevronDownIcon,
	FlagIcon,
	LoaderCircleIcon,
	SnailIcon,
	TimerIcon,
	Volume2Icon,
	WholeWordIcon,
	XIcon,
	ZapIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { CapLabel } from "@/components/ui/cap-label";
import { IconSwap } from "@/components/ui/icon-swap";
import { DiacriticBar } from "@/components/diacritic-bar";
import { KBD, PRIMARY, QUIET, SECONDARY } from "@/components/ui/learn-buttons";
import { useActiveTime } from "@/components/use-active-time";
import { prefetchSpeechQueue, speak, SpeechNotice, stopSpeaking, useActiveLanguage } from "@/components/speech";
import { sfx, warmSound } from "@/components/lesson/sound";
import { SoundControl } from "@/components/sound-control";
import { QIcon, QPie } from "@/components/quiet/icon";
import type { QIconName } from "@/components/quiet/icon-paths";
import {
	ACTIVE_TIME_HOW,
	COLUMN,
	Dock,
	endEnterBlocked,
	EnterHint,
	NotSaved,
	onFocusedControl,
	OptionTile,
	PracticeCard,
	PracticeTime,
	Pulse,
	Stat,
	Stats,
	TaskEnd,
	TaskFrame as Frame,
	VerdictDisc,
} from "@/components/task-frame";
import { startTutorChat, whyPrompt } from "@/components/lesson/tutor";
import { SettingsLink } from "@/components/settings/settings-link";
import { Bridges, BridgesContext } from "@/components/lesson/bridges";
import { sketchStages } from "@/components/lesson/case-sketch";
import { HelpLadder, PictureBox, WordCard } from "@/components/lesson/rep-panel";
import { enqueueLesson, flushOutbox, onSettled, type Recorded } from "@/components/lesson/outbox";
import { readOrigin } from "@/components/origin";
import { StampDisc } from "@/components/stamp";

const GrammarExplain = dynamic(
	() => import("@/components/lesson/grammar-explain").then((module) => module.GrammarExplain),
	{ ssr: false },
);
const TaskGrid = dynamic(() => import("@/components/lesson/task-grid").then((module) => module.TaskGrid), {
	ssr: false,
});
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
	bareUnitTitle,
	belongsToLayoutAccent,
	caseOfUnit,
	compareAnswer,
	computeFlowNudge,
	computeLessonMastery,
	diacriticSlips,
	formContrast,
	formSlip,
	genderLabel,
	gradeListen,
	isVariantMatch,
	LESSONS_TO_COMPLETE,
	lessonScore,
	patternExamples,
	repXp,
	sameSentence,
	rankLabel,
	unheardWord,
	unitDone,
	unitBridges,
	unitInfo,
	type AtlasGender,
	type FirstAnswer,
	type ItemKind,
	type LessonItem,
	type LessonFocus,
	type LessonPlan,
	type LessonScore,
	type RepVerdict,
	type StampState,
	type UnitId,
	type UnitStage,
	lessonLanguage,
	cheersFor,
	praiseFor,
	type CheerKey,
	helpSteps,
	lessonWords,
	MIN_SEND_MS,
	PATTERN_VERBS,
	pictureFor,
	translationAroundPicture,
	type HelpStep,
	type WordPicture,
} from "@/src/core";
import { fillStyle } from "@/components/ui/fill";
import { shake as shakeEl } from "@/components/motion";
import { SourcesNote } from "@/components/sources/sources-note";

type Mode = "lesson" | "blitz";

interface Rep {
	item: LessonItem;
	given: string;
	verdict: RepVerdict;
	/** Right with help: on the second try after the cue, or with the
	 *  meaning shown early. Earns half (a priced hint). */
	assisted?: boolean;
	/** Right with a recognized valid variant (e.g. zas ↔ zase). */
	variant?: boolean;
	/** The answer before any cue: what the first-try measure counts. */
	first?: FirstAnswer;
	latencyMs?: number;
}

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

const KIND_LABEL: Record<ItemKind, string> = {
	meaning: "What does it mean?",
	choose: "Choose the right form",
	type: "Type the missing word",
	build: "Build the sentence",
	listen: "Type what you hear",
};

/** A vocabulary rep blanks the word itself, so the ask is the word, not a form. */
function kindLabel(item: LessonItem): string {
	if (item.task) return item.task.kind === "grid" ? "Read the grid" : "Find the cue";
	if (item.kind === "choose" && unitInfo(item.unit).kind === "words") return "Choose the word";
	if (item.kind === "choose" && unitInfo(item.unit).kind === "pairs") return "Choose the twin";
	if (item.kind === "type" && unitInfo(item.unit).kind === "words") return "Type the word";
	return KIND_LABEL[item.kind];
}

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

/** The lesson's progress as one dash per question (the mockup's dots): teal
 *  once answered right, red for a miss, the one in front of you pale teal,
 *  the rest ahead grey. The bar is also the lesson's record. */
function LessonTrail({
	reps,
	index,
	total,
	answered,
}: {
	reps: Rep[];
	index: number;
	total: number;
	answered: boolean;
}) {
	const n = Math.max(total, 1);
	return (
		<div
			role="progressbar"
			aria-valuemin={0}
			aria-valuemax={100}
			aria-valuenow={Math.round((index / n) * 100)}
			aria-label={`${index} of ${total} done`}
			className="flex flex-1 items-center"
			data-testid="lesson-trail"
		>
			<ol className="flex w-full items-center gap-1">
				{Array.from({ length: n }, (_, i) => {
					const rep = i < index ? reps[i] : i === index && answered ? reps[i] : undefined;
					const current = i === index && !answered;
					const tone = !rep ? (current ? "bg-teal-line" : "bg-well-2") : repTone(rep);
					return <li key={i} className={cn("h-1 flex-1 rounded-full transition-colors duration-150", tone)} />;
				})}
			</ol>
		</div>
	);
}

type FirstTry = "right" | "almost" | "missed";

function firstTry(rep: Rep): FirstTry {
	if (rep.verdict === "wrong" || rep.assisted) return "missed";
	return rep.verdict === "accents" ? "almost" : "right";
}

function repTone(rep: Rep): string {
	const kind = firstTry(rep);
	return kind === "missed" ? "bg-miss" : kind === "almost" ? "bg-teal/60" : "bg-teal";
}

const MARK: Record<FirstTry, string> = {
	right: "bg-teal",
	almost: "shadow-[inset_0_0_0_2px_var(--q-teal)]",
	missed: "shadow-[inset_0_0_0_2px_var(--q-miss)]",
};

function Mark({ kind, className, style }: { kind: FirstTry; className?: string; style?: React.CSSProperties }) {
	return (
		<span className={cn("relative block overflow-hidden", MARK[kind], className)} style={style}>
			{kind === "almost" && <span className="absolute inset-x-0 bottom-0 h-1/2 bg-teal" />}
		</span>
	);
}

/** The keys that answer this kind of rep, shown beside the actions. Hidden
 *  on phone widths, where there is no keyboard to press. */
function ActionHint({ kind, options }: { kind: ItemKind; options: number }) {
	const key = (k: string) => <kbd className={KBD}>{k}</kbd>;
	return (
		<p className="hidden items-center gap-1.5 font-ui text-[13px] text-ink-3 pointer-fine:flex">
			{kind === "type" || kind === "listen" ? (
				<>{key("Enter")} to check</>
			) : kind === "build" ? (
				<>Tap the words in order · {key("Backspace")} takes one back</>
			) : options > 1 ? (
				<>
					{key("1")}–{key(String(options))} to pick
				</>
			) : null}
		</p>
	);
}

function ActionBar({
	kind,
	options,
	ready,
	blitz,
	onDontKnow,
}: {
	kind: ItemKind;
	options: number;
	ready: boolean;
	blitz: boolean;
	onDontKnow: () => void;
}) {
	return (
		<Dock>
			<div className={cn(LESSON_COLUMN, "flex min-h-20 items-center justify-between gap-4 py-4")}>
				<ActionHint kind={kind} options={options} />
				<div className="ml-auto flex items-center gap-2">
					{/* Always there, even before anything is typed: a learner who does
					    not know the answer can leave the rep without typing a guess. */}
					{!blitz && (
						<button type="button" onClick={onDontKnow} className={QUIET} data-testid="lesson-dont-know">
							I don&apos;t know
						</button>
					)}
					{kind !== "choose" && kind !== "meaning" && !blitz && (
						<button type="submit" form={REP_FORM} disabled={!ready} className={PRIMARY} data-testid="lesson-check">
							Check
						</button>
					)}
				</div>
			</div>
		</Dock>
	);
}

/** The leave question: staying is the default (focused, and what Escape
 *  does), leaving is the deliberate second choice. */
function LeaveDialog({
	answered,
	total,
	onStay,
	onLeave,
}: {
	answered: number;
	total: number;
	onStay: () => void;
	onLeave: () => void;
}) {
	return (
		<div
			className="lanna-fade fixed inset-0 z-50 grid place-items-center bg-[rgb(var(--q-shadow-rgb)/0.45)] p-6"
			onClick={onStay}
		>
			<div
				role="alertdialog"
				aria-modal="true"
				aria-labelledby="lesson-leave-title"
				aria-describedby="lesson-leave-body"
				onClick={(e) => e.stopPropagation()}
				className="lanna-menu-in q-card w-full max-w-sm p-6 text-center shadow-raise-hi"
				data-testid="lesson-leave-confirm"
			>
				<h2 id="lesson-leave-title" className="font-ui text-xl font-semibold tracking-[-0.018em] text-foreground">
					Leave this lesson?
				</h2>
				<p id="lesson-leave-body" className="mt-2 font-prose text-[15px] leading-relaxed text-ink-3">
					You have answered {answered} of {total}. If you leave now,{" "}
					{answered === 1 ? "that answer is" : "those answers are"} dropped and the lesson does not count.
				</p>
				<div className="mt-6 flex flex-col gap-2">
					<button type="button" autoFocus onClick={onStay} className={PRIMARY} data-testid="lesson-leave-stay">
						Keep going
					</button>
					<button type="button" onClick={onLeave} className={QUIET} data-testid="lesson-leave-confirm-leave">
						Leave
					</button>
				</div>
			</div>
		</div>
	);
}

// ─── One rep ────────────────────────────────────────────────────────────────

/** The rep's form: the footer's Check submits it from outside. */
const REP_FORM = "lesson-rep";

function statusLine(current: Rep | null, miss: string | null): string {
	if (current) {
		const { item, verdict } = current;
		const expected =
			item.kind === "meaning"
				? item.translation
				: item.kind === "build"
					? item.sentence
					: item.pair
						? (item.form ?? item.answer)
						: item.answer;
		if (verdict === "exact") return current.assisted ? "Right, with help." : "Right.";
		return `${verdict === "accents" ? "Almost: check the accents." : "Not quite."} Correct answer: ${expected}`;
	}
	return miss !== null ? `Not “${miss}”. One more try.` : "";
}
const LESSON_COLUMN = cn(COLUMN, "lg:max-w-6xl");

/** From the practiced stage on, a type or choose rep hides the English
 *  until the answer: the Slovak sentence has to be parsed to know the
 *  form (parsing at speed is the gap the lessons found), and the
 *  dictionary-form chip is cue enough. A relearn rep and a new unit keep
 *  it (docs/research/desirable-difficulties.md). */
function hidesMeaning(stage: LessonPlan["stage"], item: LessonItem): boolean {
	if (!stage || stage === "new") return false;
	if (item.again) return false;
	return item.kind === "type" || item.kind === "choose";
}

function hintFor(item: LessonItem): string {
	// A vocabulary rep blanks the word itself, so its hint is the meaning;
	// a grammar rep shows the dictionary form (core/lesson.ts decides).
	return item.hint ?? item.lemma;
}

/** The cue under the sentence, labeled so it never reads as a stray word:
 *  "means" for a vocabulary rep (the English), "base form" for a grammar
 *  rep (the dictionary form to inflect). */
function HintChip({ item, pictured }: { item: LessonItem; pictured: boolean }) {
	const lang = useActiveLanguage();
	const pairs = unitInfo(item.unit).kind === "pairs";
	const meaning = (unitInfo(item.unit).kind === "words" || pairs) && !!item.hint;
	// On a meaning rep the word's meaning would answer the question.
	const answers = meaning && !pairs && item.kind === "meaning";
	return (
		<>
			{!pictured && !answers && (
				<span className="q-pair mr-2" data-testid="lesson-hint-chip">
					<s>{pairs ? "twins" : meaning ? "means" : "base form"}</s>
					<span lang={meaning && !pairs ? undefined : lang?.code}>{hintFor(item)}</span>
				</span>
			)}
			{item.person && item.kind !== "meaning" && (
				<span className="q-pair mr-2" data-testid="lesson-person-chip">
					<s>for</s>
					<span>{item.person}</span>
				</span>
			)}
		</>
	);
}

function repIcon(item: LessonItem): QIconName {
	if (item.kind === "listen" || item.kind === "meaning") return "listen";
	return unitInfo(item.unit).kind === "words" ? "words" : "grammar";
}

const PLAY_BIG =
	"lanna-press flex size-14 shrink-0 items-center justify-center rounded-xl bg-teal text-[var(--q-on-teal)] shadow-[inset_0_1px_0_rgb(255_255_255/0.12),0_1px_2px_rgb(10_84_82/0.35)] hover:bg-teal-2";
const PLAY_SLOW =
	"lanna-press flex size-11 shrink-0 items-center justify-center rounded-[10px] bg-card text-ink-3 shadow-[0_0_0_1px_var(--q-line-2)] hover:bg-well hover:text-ink-2";
const PLAY_SMALL =
	"lanna-press flex size-9 shrink-0 items-center justify-center rounded-[10px] bg-teal-wash text-teal-2 hover:bg-[var(--q-teal-line)]";
/** The target form in a sentence that is read, not blanked (a meaning rep, a twin). */
const MARKED =
	"bg-transparent px-0.5 font-semibold text-teal-2 underline decoration-teal decoration-2 underline-offset-[6px]";
/** The slot the answer sits in: the mockup's `.q-slot`, sized to the 44px sentence. */
const SLOT = "inline-flex h-12 items-center align-baseline sm:h-[58px]";

function RepView({
	item,
	tag,
	locked,
	result,
	miss,
	hidesMeaning,
	help,
	helps,
	canReturn,
	onHelp,
	onGrade,
	onReady,
	eyebrow,
	place,
}: {
	item: LessonItem;
	tag: string;
	locked: boolean;
	result: Rep | null;
	miss: string | null;
	hidesMeaning: boolean;
	help: readonly HelpStep[];
	helps: boolean;
	canReturn: boolean;
	onHelp: (step: HelpStep) => void;
	onGrade: (given: string, verdict: RepVerdict) => void;
	onReady: (ready: boolean) => void;
	eyebrow: string;
	place?: string;
}) {
	const info = unitInfo(item.unit);
	const picture = shownPicture(item);
	const stepsFor = (retyped: boolean) =>
		helps
			? helpSteps({
					kind: item.kind,
					vocabulary: info.kind === "words",
					pairs: info.kind === "pairs",
					hidesMeaning,
					hasForm: !!item.form,
					retyped,
					task: !!item.task,
				})
			: [];
	const steps = stepsFor(item.kind === "choose" && miss !== null);
	const side = !!picture || stepsFor(false).length > 0;
	const card = locked && helps && item.card && !item.task ? <WordCard item={item} tag={tag} /> : null;
	const task = (
		<PracticeCard
			icon={repIcon(item)}
			title={item.again ? `${eyebrow} · Once more` : eyebrow}
			sub={miss !== null && item.kind === "choose" ? kindLabel({ ...item, kind: "type" }) : kindLabel(item)}
			right={place}
		>
			{item.task ? (
				<TaskRep item={item} locked={locked} result={result} onGrade={onGrade} />
			) : item.kind === "build" ? (
				<BuildRep item={item} locked={locked} onGrade={onGrade} onReady={onReady} />
			) : (
				<ClozeRep
					item={item}
					tag={tag}
					locked={locked}
					result={result}
					miss={miss}
					hideMeaning={hidesMeaning}
					picture={picture}
					onGrade={onGrade}
					onReady={onReady}
				/>
			)}
		</PracticeCard>
	);
	if (!side) {
		return (
			<div data-word-lookup-enabled={locked ? "true" : "false"} className="max-w-3xl" data-testid="rep-single">
				{task}
				{card && <div className="lanna-rise mt-8 max-w-xl">{card}</div>}
				{!locked && steps.length > 0 && (
					<HelpLadder
						steps={steps}
						used={help}
						missed={miss !== null}
						canReturn={canReturn}
						item={item}
						onUse={onHelp}
						className="mt-8 max-w-xl"
					/>
				)}
			</div>
		);
	}
	return (
		<div
			data-word-lookup-enabled={locked ? "true" : "false"}
			className="flex flex-col gap-6 lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(18rem,23rem)] lg:grid-rows-[auto_1fr] lg:gap-x-16 lg:gap-y-5"
			data-testid="rep-split"
		>
			{picture && (
				<PictureBox picture={picture} label={hintFor(item)} className="h-32 lg:col-start-2 lg:row-start-1 lg:h-56" />
			)}
			<div className="min-w-0 lg:col-start-1 lg:row-span-2 lg:row-start-1">{task}</div>
			<div className={cn("min-w-0 lg:col-start-2", picture ? "lg:row-start-2" : "lg:row-start-1 lg:row-span-2")}>
				{card ? (
					<div className="lanna-rise">{card}</div>
				) : (
					!locked &&
					steps.length > 0 && (
						<HelpLadder
							steps={steps}
							used={help}
							missed={miss !== null}
							canReturn={canReturn}
							item={item}
							onUse={onHelp}
						/>
					)
				)}
			</div>
		</div>
	);
}

function shownPicture(item: LessonItem): WordPicture | undefined {
	if (item.task || item.kind === "meaning" || item.kind === "listen" || item.kind === "build") return undefined;
	if (unitInfo(item.unit).kind === "pairs") return undefined;
	return pictureFor(item.unit, item.lemma, item.translation);
}

/** After a first miss: the smallest cue and one more try. The trigger word
 *  (the preposition that decides the case) when there is one, else which
 *  form is wanted in plain words; never the rule, never the bridge — those
 *  come with the answer after the second miss. A graded hint keeps the
 *  retry a retrieval, not a reading (Aleven & Koedinger 2002; docs/
 *  research/desirable-difficulties.md). A missed choice retries typed. */
function HintPanel({
	item,
	miss,
	wasChoice,
	tag,
}: {
	item: LessonItem;
	miss: string;
	wasChoice: boolean;
	tag: string;
}) {
	const vocabulary = unitInfo(item.unit).kind === "words";
	const pairs = unitInfo(item.unit).kind === "pairs";
	const slip = !vocabulary && !pairs ? formSlip({ answer: item.answer, lemma: item.lemma, given: miss }) : undefined;
	const mismatch =
		slip === "same-word"
			? formContrast(
					{
						given: miss,
						answer: item.answer,
						lemma: item.lemma,
						neededCase: caseOfUnit(item.unit),
						isNoun: item.cat === "Nouns",
						declension: item.declension,
						forms: item.forms,
					},
					tag,
				).mismatch
			: undefined;
	return (
		<div className="lanna-rise mt-6 rounded-[14px] bg-well px-5 py-4" data-testid="lesson-hint">
			<p className="font-ui text-[15px] font-semibold tracking-[-0.01em] text-foreground">
				Not “<span lang={lessonLanguage()}>{miss}</span>”.{" "}
				{item.kind === "listen" ? "Listen again and try once more." : wasChoice ? "Now type it." : "One more try."}
			</p>
			<div className="mt-2 flex flex-col gap-1 font-prose text-[15px] leading-relaxed">
				{item.kind === "listen" ? (
					<ListenCue heard={unheardWord(item.sentence, miss, tag)} />
				) : item.pair?.cue ? (
					<p className="text-foreground">{item.pair.cue}</p>
				) : slip === "base" ? (
					<p className="text-foreground">
						<span className="font-semibold text-miss">“{miss}”</span> is the dictionary form.{" "}
						{item.trigger ? (
							<>
								Look at{" "}
								<span className="rounded-[5px] bg-card px-1.5 font-semibold text-teal-2" lang={lessonLanguage()}>
									{item.trigger}
								</span>
								: it needs a case ending.
							</>
						) : item.form ? (
							<>
								Wanted: <span className="font-semibold">{item.form}</span>.
							</>
						) : (
							<>Change the ending to fit this sentence.</>
						)}
					</p>
				) : mismatch?.kind === "number" ? (
					<p className="text-foreground" data-testid="lesson-hint-number">
						<span className="font-semibold text-miss">“{miss}”</span> is {mismatch.grammarCase} {mismatch.given}. The
						case is right; this sentence needs the {mismatch.needed}.
					</p>
				) : slip === "same-word" ? (
					<p className="text-foreground">
						<span className="font-semibold text-miss">“{miss}”</span>{" "}
						{mismatch ? <>is the {mismatch.given.join(" or ")}.</> : "has another ending."}{" "}
						{item.trigger ? (
							<>
								Look at{" "}
								<span className="rounded-[5px] bg-card px-1.5 font-semibold text-teal-2" lang={lessonLanguage()}>
									{item.trigger}
								</span>
								: it decides the case ending.
							</>
						) : item.form ? (
							<>
								Wanted: <span className="font-semibold">{item.form}</span>.
							</>
						) : (
							<>Check which case is needed here.</>
						)}
					</p>
				) : item.trigger ? (
					<p className="text-foreground">
						Look at{" "}
						<span className="rounded-[5px] bg-card px-1.5 font-semibold text-teal-2" lang={lessonLanguage()}>
							{item.trigger}
						</span>
						: it decides the form.
					</p>
				) : item.form && !vocabulary ? (
					// A pairs rep is typed as the twin's dictionary form (what the
					// options showed), not the inflected form the sentence has.
					<p className="text-foreground">Wanted: {pairs ? item.answer : item.form}.</p>
				) : (
					<p className="text-foreground">
						{vocabulary ? (
							<>Find the word for “{hintFor(item)}”.</>
						) : (
							"Read the whole sentence again: who does what, and which case follows."
						)}
					</p>
				)}
			</div>
		</div>
	);
}

function ListenCue({ heard }: { heard: string | undefined }) {
	if (!heard) return <p className="text-foreground">A word is missing or in the wrong order.</p>;
	return (
		<p className="text-foreground">
			<span className="font-semibold text-miss" lang={lessonLanguage()}>
				“{heard}”
			</span>{" "}
			is not in the sentence.
		</p>
	);
}

function ClozeRep({
	item,
	tag,
	locked,
	result,
	miss,
	hideMeaning,
	picture,
	onGrade,
	onReady,
}: {
	item: LessonItem;
	tag: string;
	locked: boolean;
	result: Rep | null;
	miss: string | null;
	hideMeaning: boolean;
	picture: WordPicture | undefined;
	onGrade: (given: string, verdict: RepVerdict) => void;
	onReady: (ready: boolean) => void;
}) {
	const pictured = !!picture;
	const lang = useActiveLanguage();
	const [given, setGiven] = useState("");
	const inputRef = useRef<HTMLInputElement>(null);
	// A missed choice retries typed: recognition failed, so the second try
	// is production (recall beats recognition; a second pick from three
	// would be a guess).
	const retypes = item.kind === "choose" && miss !== null;
	const typed = item.kind === "type" || item.kind === "listen" || retypes;
	const listen = item.kind === "listen";
	// A meaning rep is input: the whole sentence, spoken as it appears, the
	// target form marked, and three meanings to choose from.
	const meaning = item.kind === "meaning";
	// A pairs rep (Dvojičky): the sentence shows the twin's real form, and
	// the choice between the pair's two lemmas is the question.
	const pairsRep = unitInfo(item.unit).kind === "pairs";
	const target = pairsRep ? (item.form ?? item.answer) : item.answer;

	useEffect(() => {
		if (typed) inputRef.current?.focus();
		if (listen || meaning) void speak(item.sentence).catch(() => {});
	}, [item, typed, listen, meaning]);

	useEffect(() => onReady(given.trim().length > 0), [given, onReady]);

	// The retry: select the wrong answer so typing replaces it; a missed
	// choice starts an empty field.
	useEffect(() => {
		if (miss === null || !typed) return;
		inputRef.current?.focus();
		inputRef.current?.select();
	}, [miss, typed]);

	const submit = () => {
		if (locked || !given.trim()) return;
		onGrade(given, listen ? gradeListen(item, given, tag) : compareAnswer(item.answer, given, tag, item.alternatives));
	};

	/** An option's verdict: a form against the answer, a meaning against
	 *  the translation. */
	const judge = (o: string): RepVerdict =>
		meaning ? (o === item.translation ? "exact" : "wrong") : compareAnswer(item.answer, o, tag, item.alternatives);

	// 1–4 pick an option (not during a typed retry).
	useEffect(() => {
		if ((item.kind !== "choose" && !meaning) || locked || retypes) return;
		const onKey = (e: KeyboardEvent) => {
			if (belongsToLayoutAccent(e) || e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
			const n = Number(e.key);
			const opt = item.options?.[n - 1];
			if (opt && opt !== miss) {
				e.preventDefault();
				onGrade(opt, judge(opt));
			}
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	});

	// The filled-in word is the right form, so it reads as right (green) even
	// after a miss; the bar below says what was wrong.
	const verdictInk = result
		? result.verdict === "accents"
			? "text-ink-2 underline decoration-ink-3 decoration-2 underline-offset-[8px]"
			: "text-teal-2 underline decoration-teal decoration-2 underline-offset-[8px]"
		: "";
	// During the retry the trigger word is underlined: noticing it is the skill.
	const triggerAt = miss !== null && item.trigger ? item.before.trimEnd().lastIndexOf(" ") + 1 : -1;
	const beforeText =
		triggerAt >= 0 &&
		item.before
			.trimEnd()
			.slice(triggerAt)
			.toLocaleLowerCase(tag)
			.replace(/^[„“"'(]+/, "") === item.trigger ? (
			<span>
				{item.before.slice(0, triggerAt)}
				<span className="underline decoration-teal decoration-[3px] underline-offset-[8px]">
					{item.before.trimEnd().slice(triggerAt)}
				</span>
				{item.before.slice(item.before.trimEnd().length)}
			</span>
		) : (
			<span>{item.before}</span>
		);

	const input = (className: string) => (
		<input
			ref={inputRef}
			value={given}
			onChange={(e) => setGiven(e.target.value)}
			aria-label={listen ? "What you hear" : "Missing word"}
			placeholder={listen ? "Type what you hear" : undefined}
			data-testid="lesson-input"
			autoComplete="off"
			autoCorrect="off"
			autoCapitalize="off"
			spellCheck={false}
			className={cn(
				"rounded-[10px] caret-teal outline-none transition-colors selection:bg-teal/25 placeholder:font-normal placeholder:text-ink-4",
				className,
			)}
		/>
	);

	// Listening before the answer: nothing to read, only to hear and type.
	if (listen && !locked) {
		return (
			<form id={REP_FORM} onSubmit={(e) => (e.preventDefault(), submit())}>
				<div className="flex items-center gap-3">
					<button
						type="button"
						onClick={() => void speak(item.sentence)}
						aria-label="Play the sentence"
						className={PLAY_BIG}
					>
						<Volume2Icon className="size-6" strokeWidth={1.6} />
					</button>
					<button
						type="button"
						onClick={() => void speak(item.sentence, undefined, { slow: true })}
						aria-label="Play slowly"
						title="Play slowly"
						className={PLAY_SLOW}
					>
						<SnailIcon className="size-5" strokeWidth={1.6} />
					</button>
				</div>
				{input(
					"mt-6 block h-14 w-full bg-card px-4 font-prose text-2xl font-medium tracking-[-0.01em] text-foreground shadow-[inset_0_0_0_1px_var(--q-line-2)] focus:shadow-[inset_0_0_0_1.5px_var(--q-teal)]",
				)}
				<DiacriticBar variant="keys" className="mt-4" />
				{miss !== null && <HintPanel item={item} miss={miss} wasChoice={false} tag={tag} />}
			</form>
		);
	}

	return (
		<div>
			{meaning && (
				<div className="mb-6 flex items-center gap-3">
					<button
						type="button"
						onClick={() => void speak(item.sentence)}
						aria-label="Play the sentence"
						className={PLAY_BIG}
					>
						<Volume2Icon className="size-6" strokeWidth={1.6} />
					</button>
					<button
						type="button"
						onClick={() => void speak(item.sentence, undefined, { slow: true })}
						aria-label="Play slowly"
						title="Play slowly"
						className={PLAY_SLOW}
					>
						<SnailIcon className="size-5" strokeWidth={1.6} />
					</button>
				</div>
			)}
			<div className="relative">
				<form id={REP_FORM} onSubmit={(e) => (e.preventDefault(), submit())}>
					<p
						className="font-prose text-[28px] font-semibold leading-[1.5] tracking-[-0.032em] text-foreground sm:text-[44px] sm:leading-[64px]"
						lang={lessonLanguage()}
					>
						{beforeText}
						{meaning ? (
							// Input: the form is there to be met, not produced — marked, never blanked.
							<mark className={MARKED}>{item.answer}</mark>
						) : locked ? (
							<span className={cn("lanna-pop", SLOT, verdictInk)}>{pairsRep ? target : item.answer}</span>
						) : pairsRep && !typed ? (
							// Dvojičky: the twin's form is the evidence, so it stays marked
							// and the choice between the two lemmas is the question.
							<mark className={MARKED}>{target}</mark>
						) : typed ? (
							// Grows with what is typed (a hidden twin sizes it), so a long
							// answer is never clipped.
							<span
								className="relative mx-1 inline-block max-w-full align-baseline"
								style={{ minWidth: `${Math.max(4, item.answer.length + 2)}ch` }}
							>
								<span aria-hidden="true" className="invisible inline-block whitespace-pre px-3.5 font-semibold">
									{given || " "}
								</span>
								{input(
									"peer absolute inset-0 z-10 h-full w-full rounded-none bg-transparent px-1 py-0 font-semibold leading-[inherit] text-foreground outline-none",
								)}
								<span
									aria-hidden="true"
									className="pointer-events-none absolute inset-x-0 top-[31px] z-0 h-0.5 bg-ink-4 peer-focus:bg-teal sm:top-[47px]"
								/>
							</span>
						) : (
							<span className="q-blank mx-1 w-[5ch]" aria-label="blank" />
						)}
						<span>{item.after}</span>
					</p>
					<p className="mt-3 font-prose text-base text-ink-2">
						<HintChip item={item} pictured={pictured} />
						{meaning && !locked ? (
							<span className="text-ink-3">Hear it, then pick what it means.</span>
						) : hideMeaning && !locked ? null : picture && !locked ? (
							<span data-testid="lesson-translation">
								{translationAroundPicture(item.translation, picture).map((part, i) =>
									i % 2 ? <span key={i} className="q-blank mx-0.5 w-[4ch]" aria-label="the pictured word" /> : part,
								)}
							</span>
						) : (
							item.translation
						)}
						{locked && !meaning && (
							<button
								type="button"
								onClick={() => void speak(item.sentence)}
								aria-label="Play the sentence"
								title="Play again"
								className="lanna-press ml-2 inline-flex size-8 translate-y-[3px] items-center justify-center rounded-full bg-well align-baseline text-ink-2 hover:bg-well-2"
							>
								<Volume2Icon className="size-4" strokeWidth={1.6} />
							</button>
						)}
					</p>
					{typed && !locked && <DiacriticBar variant="keys" className="mt-5" />}
				</form>
			</div>

			{miss !== null && !locked && <HintPanel item={item} miss={miss} wasChoice={retypes} tag={tag} />}

			{(item.kind === "choose" || meaning) && !retypes && (
				<div
					className={cn("mt-7 grid gap-3", meaning ? "grid-cols-1" : "grid-cols-1 sm:grid-cols-2")}
					data-testid="lesson-options"
				>
					{item.options!.map((o, i) => {
						const picked = result?.given === o;
						const right = locked && judge(o) === "exact";
						const ruledOut = !locked && miss === o;
						return (
							<OptionTile
								key={o}
								n={i + 1}
								lang={meaning ? undefined : lang?.code}
								disabled={locked || ruledOut}
								onClick={() => onGrade(o, judge(o))}
								state={right ? "right" : picked ? "wrong" : locked ? "dim" : ruledOut ? "ruled-out" : "idle"}
							>
								{o}
							</OptionTile>
						);
					})}
				</div>
			)}
		</div>
	);
}

/** A form-reading task (aspect chapters, src/core/aspect-tasks.ts). A grid
 *  shows its forms and asks which cell holds one; a cue shows the sentence and
 *  asks which word decided its form. Both are a choice, never typed and never
 *  retried; the answer and the Why? panel follow the choice. */
function TaskRep({
	item,
	locked,
	result,
	onGrade,
}: {
	item: LessonItem;
	locked: boolean;
	result: Rep | null;
	onGrade: (given: string, verdict: RepVerdict) => void;
}) {
	const lang = useActiveLanguage();
	const task = item.task!;
	const options = item.options ?? [];
	const grid = task.kind === "grid";
	const judge = (o: string): RepVerdict => (o === item.answer ? "exact" : "wrong");

	useEffect(() => {
		if (locked) return;
		const onKey = (e: KeyboardEvent) => {
			const opt = options[Number(e.key) - 1];
			if (opt) {
				e.preventDefault();
				onGrade(opt, judge(opt));
			}
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	});

	return (
		<div>
			{task.kind === "grid" ? (
				<>
					<p className="font-prose text-xl leading-snug text-foreground">
						Which cell does{" "}
						<span className="font-semibold" lang={lessonLanguage()}>
							{task.form}
						</span>{" "}
						belong in?
					</p>
					<TaskGrid task={task} revealed={locked} />
				</>
			) : (
				<>
					<p className="font-ui text-[14px] text-ink-3">{task.question}</p>
					<p
						className="mt-3 font-prose text-[28px] font-semibold leading-[1.5] tracking-[-0.032em] text-foreground sm:text-[44px] sm:leading-[64px]"
						lang={lessonLanguage()}
					>
						{item.sentence}
					</p>
				</>
			)}
			<div className="mt-7 grid grid-cols-1 gap-3 sm:grid-cols-2" data-testid="lesson-options">
				{options.map((o, i) => {
					const picked = result?.given === o;
					const right = locked && judge(o) === "exact";
					return (
						<OptionTile
							key={o}
							n={i + 1}
							lang={grid ? undefined : lang?.code}
							disabled={locked}
							onClick={() => onGrade(o, judge(o))}
							state={right ? "right" : picked ? "wrong" : locked ? "dim" : "idle"}
						>
							{o}
						</OptionTile>
					);
				})}
			</div>
		</div>
	);
}

function BuildRep({
	item,
	locked,
	onGrade,
	onReady,
}: {
	item: LessonItem;
	locked: boolean;
	onGrade: (given: string, verdict: RepVerdict) => void;
	onReady: (ready: boolean) => void;
}) {
	// Bank entries by position (words can repeat in a sentence).
	const [picked, setPicked] = useState<number[]>([]);
	const bank = item.bank ?? [];
	const tokens = item.tokens ?? [];

	useEffect(() => onReady(picked.length > 0), [picked, onReady]);

	const check = () => {
		if (locked || picked.length === 0) return;
		const given = picked.map((i) => bank[i]!);
		onGrade(given.join(" "), sameSentence(tokens, given) ? "exact" : "wrong");
	};

	useEffect(() => {
		if (locked) return;
		const onKey = (e: KeyboardEvent) => {
			if (e.key === "Backspace") {
				e.preventDefault();
				setPicked((p) => p.slice(0, -1));
			} else if (e.key === "Enter") {
				e.preventDefault();
				check();
			}
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	});

	const tile =
		"rounded-md bg-card px-3.5 py-2 font-prose text-xl font-medium tracking-[-0.01em] text-foreground shadow-raise";
	return (
		<form id={REP_FORM} onSubmit={(e) => (e.preventDefault(), check())}>
			<p
				data-no-word-lookup="true"
				className="font-prose text-[22px] font-medium leading-snug tracking-[-0.018em] text-foreground"
			>
				“{item.translation}”
			</p>
			{/* After the answer: the sentence as one line, with a replay button
			    (it also plays on its own when the answer lands). */}
			{locked && (
				<div className="lanna-pop mt-6 flex items-center gap-3" data-testid="build-sentence">
					<button
						type="button"
						onClick={() => void speak(item.sentence)}
						aria-label="Play the sentence"
						className={PLAY_SMALL}
					>
						<Volume2Icon className="size-[18px]" strokeWidth={1.6} />
					</button>
					<p
						className="font-prose text-[22px] font-semibold tracking-[-0.018em] text-foreground"
						lang={lessonLanguage()}
					>
						{item.sentence}
					</p>
				</div>
			)}
			<div
				className="mt-6 flex min-h-[4.5rem] flex-wrap items-center gap-2 rounded-2xl bg-well p-2"
				data-testid="build-answer"
			>
				{picked.map((bi, k) => (
					<button
						key={`${bi}-${k}`}
						type="button"
						disabled={locked}
						onClick={() => setPicked((p) => p.filter((_, j) => j !== k))}
						className={cn("lanna-pop", tile)}
						lang={lessonLanguage()}
					>
						{bank[bi]}
					</button>
				))}
			</div>
			<div className="mt-8 flex flex-wrap justify-center gap-2">
				{bank.map((w, bi) => {
					const used = picked.includes(bi);
					return (
						<button
							key={bi}
							type="button"
							disabled={locked || used}
							onClick={() => {
								sfx.tap();
								setPicked((p) => [...p, bi]);
							}}
							className={cn(
								tile,
								"transition-colors",
								used ? "bg-well-2 text-transparent shadow-none" : "hover:bg-well",
							)}
							lang={lessonLanguage()}
						>
							{w}
						</button>
					);
				})}
			</div>
		</form>
	);
}

// ─── Feedback ───────────────────────────────────────────────────────────────

function FeedbackSheet({
	rep,
	tag,
	onContinue,
	onAskTutor,
	askingTutor,
	tutorError,
	last,
	comesBack,
	examples,
}: {
	rep: Rep;
	tag: string;
	onContinue: () => void;
	onAskTutor: () => void;
	askingTutor: boolean;
	tutorError: string | null;
	last: boolean;
	comesBack: boolean;
	examples: LessonItem[];
}) {
	const lang = useActiveLanguage();
	const praise = useMemo(() => praiseFor(lessonLanguage(), Math.floor(Math.random() * 1000)), []);
	const { item, verdict, given } = rep;
	// After a miss the rule opens by itself: feedback after a failed
	// retrieval should explain, not only correct (Butler, Godbole & Marsh
	// 2013). A right answer keeps it behind Why?.
	const [open, setOpen] = useState(verdict === "wrong" && item.kind !== "build" && item.kind !== "meaning");
	const bridgeLangs = useContext(BridgesContext);
	const info = unitInfo(item.unit);
	// A whole typed sentence (listening) is answered with the whole sentence.
	const expected =
		item.kind === "meaning"
			? item.translation
			: item.kind === "build" || (item.kind === "listen" && given.trim().includes(" "))
				? item.sentence
				: item.answer;
	const slips = verdict === "accents" ? new Set(diacriticSlips(expected, given, tag)) : new Set<number>();
	const tone =
		verdict === "exact"
			? {
					bg: "bg-teal-wash shadow-[0_-1px_0_var(--q-teal-line)]",
					ink: "text-teal-2",
					title: rep.assisted ? "Got it, with help" : praise.text,
				}
			: verdict === "accents"
				? {
						bg: "bg-well shadow-[0_-1px_0_var(--q-line)]",
						ink: "text-ink-2",
						title: "Almost! Check the accents",
					}
				: {
						bg: "bg-miss-soft shadow-[0_-1px_0_color-mix(in_srgb,var(--q-miss)_45%,transparent)]",
						ink: "text-miss",
						title: "Not quite",
					};
	const titleLang = verdict === "exact" && !rep.assisted ? praise.lang : undefined;
	const canExplain = item.kind !== "build";
	const [more, setMore] = useState(false);
	const hasMore =
		!!item.pair?.bridge ||
		!!item.pair?.explain ||
		unitBridges(item.unit, bridgeLangs).length > 0 ||
		examples.length > 0;
	const [marked, setMarked] = useState(false);
	// "Tricky": put the word in the review deck now, ahead of its turn.
	const mark = async () => {
		setMarked(true);
		try {
			await fetch("/api/review/enqueue", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ slugs: [item.slug] }),
			});
		} catch {
			setMarked(false);
		}
	};
	const inDeck = marked || (item.known !== null && item.known !== undefined);
	return (
		<div
			className={cn("lanna-rise", tone.bg)}
			data-testid="lesson-feedback"
			data-verdict={verdict}
			data-word-lookup-enabled="true"
		>
			<div className={cn(LESSON_COLUMN, "max-h-[45dvh] overflow-y-auto overscroll-contain py-4")}>
				{/* Header row: verdict on the left, actions on the right, on one line. */}
				<div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
					<div className="flex items-center gap-3">
						{verdict === "accents" ? (
							<span
								className="flex size-6 shrink-0 items-center justify-center rounded-full bg-ink-3 font-ui text-xs font-semibold text-[var(--q-bg)]"
								aria-hidden="true"
							>
								!
							</span>
						) : (
							<VerdictDisc ok={verdict === "exact"} />
						)}
						<p
							className={cn("font-ui text-[19px] font-semibold leading-tight tracking-[-0.015em]", tone.ink)}
							lang={titleLang}
						>
							{tone.title}
						</p>
						{comesBack && <span className="font-ui text-[13px] text-ink-3">Comes back at the end of the lesson</span>}
					</div>
					<div className="flex flex-wrap items-center gap-2 [&>button]:whitespace-nowrap">
						{verdict === "exact" && (
							<button
								type="button"
								onClick={() => void mark()}
								disabled={inDeck}
								className={cn(SECONDARY, "gap-1.5 disabled:opacity-70")}
								data-testid="lesson-tricky"
								title={inDeck ? "This word is in your review deck" : "Add this word to your review deck"}
							>
								<IconSwap
									activeKey={inDeck ? "saved" : "unsaved"}
									icons={[
										{ key: "unsaved", icon: <BookmarkIcon className="size-4" strokeWidth={1.6} /> },
										{ key: "saved", icon: <BookmarkCheckIcon className="size-4" strokeWidth={1.6} /> },
									]}
								/>
								{inDeck ? "In your deck" : "Add to deck"}
							</button>
						)}
						{canExplain && (
							<button
								type="button"
								onClick={() => setOpen((o) => !o)}
								aria-expanded={open}
								className={SECONDARY}
								data-testid="lesson-why"
							>
								{open ? "Hide" : "Why?"}
							</button>
						)}
						<button type="button" autoFocus onClick={onContinue} data-testid="lesson-continue" className={PRIMARY}>
							{last ? "Finish" : "Continue"}
						</button>
					</div>
				</div>

				{/* Details, aligned under the title (past the badge). */}
				<div className="mt-3 flex flex-col gap-3 sm:pl-9">
					{verdict !== "exact" && (
						<p className="font-prose text-[17px] text-foreground">
							{item.kind === "meaning" ? "It meant:" : "Correct answer:"}{" "}
							<span
								className="font-semibold"
								lang={item.kind === "meaning" || item.task?.kind === "grid" ? undefined : lang?.code}
							>
								{[...expected].map((ch, i) => (
									<span
										key={i}
										className={slips.has(i) ? `underline decoration-2 underline-offset-4 ${tone.ink}` : undefined}
									>
										{ch}
									</span>
								))}
							</span>
							{verdict === "wrong" && given && (
								<span className="text-[15px] text-ink-3">
									{" "}
									· {item.kind === "meaning" ? "you picked" : "you wrote"} “
									<span lang={item.kind === "meaning" || item.task?.kind === "grid" ? undefined : lang?.code}>
										{given}
									</span>
									”
								</span>
							)}
						</p>
					)}
					{verdict === "exact" && rep.variant && (
						<div
							className="rounded-[10px] bg-card px-3.5 py-2.5 font-prose text-[15px] shadow-[inset_0_0_0_1px_var(--q-teal-line)]"
							data-testid="variant-accepted"
						>
							<span className="font-semibold text-teal-2">Also accepted: “{given}”</span>
							<span className="text-muted-foreground"> · This sentence uses </span>
							<b className="font-semibold text-foreground" lang={lessonLanguage()}>
								{item.answer}
							</b>
							.
						</div>
					)}
					{verdict === "exact" && (
						<dl className="flex flex-wrap gap-2" data-testid="right-meta">
							{(item.form || !item.card) && (
								<Fact
									icon={<WholeWordIcon className="size-4" strokeWidth={1.6} />}
									label={item.form ? "Form" : "Word"}
									value={item.form ?? `${item.lemma} · ${item.gloss.split(/[;,(]/)[0]!.trim()}`}
								/>
							)}
							{rankLabel(item.rank, item.cat) && (
								<Fact
									icon={<ChartColumnIcon className="size-4" strokeWidth={1.6} />}
									label="How common"
									value={rankLabel(item.rank, item.cat)!}
								/>
							)}
							<Fact
								icon={<BrainIcon className="size-4" strokeWidth={1.6} />}
								label="Memory"
								value={knownLine(item.known)!}
							/>
						</dl>
					)}
				</div>

				{/* "Why?" opens here, under the verdict: the lesson stays where it is. */}
				{open && (
					<div className="lanna-rise mt-3 sm:pl-9" data-testid="lesson-why-panel">
						<div className="rounded-[10px] bg-card px-3.5 py-2.5 font-prose text-[15px] leading-relaxed text-foreground shadow-[inset_0_0_0_1px_var(--q-line-2)]">
							<span className={cn(WHY_LABEL, "mr-2")}>{info.kind === "words" ? "Tip" : "Rule"}</span>
							{item.trigger && (
								<>
									<span className="rounded-[5px] bg-well px-1.5 font-semibold text-teal-2" lang={lessonLanguage()}>
										{item.trigger}
									</span>{" "}
									decides the form here.{" "}
								</>
							)}
							{item.pair?.rule ?? info.rule}
						</div>
						{hasMore && (
							<button
								type="button"
								onClick={() => setMore((m) => !m)}
								aria-expanded={more}
								data-testid="lesson-more"
								className="mt-2 inline-flex items-center gap-1 rounded-md px-1.5 py-1 font-ui text-[13px] font-[550] text-ink-3 hover:bg-card hover:text-ink-2"
							>
								{more ? "Less" : "Parallels and examples"}
								<ChevronDownIcon
									className={cn("size-3.5 transition-transform", more && "rotate-180")}
									strokeWidth={1.8}
									aria-hidden="true"
								/>
							</button>
						)}
						{(more || !hasMore) && (
							<div className="lanna-rise mt-2 flex flex-col gap-4">
								{item.pair?.explain && <GrammarExplain explain={item.pair.explain} />}
								<dl className="grid gap-x-6 gap-y-2 font-prose text-[15px] leading-relaxed sm:grid-cols-[6rem_1fr]">
									{item.pair?.bridge ? (
										<>
											<dt className={WHY_LABEL}>Parallels</dt>
											<dd className="text-foreground">{item.pair.bridge}</dd>
										</>
									) : (
										unitBridges(item.unit, bridgeLangs).length > 0 && (
											<>
												<dt className={WHY_LABEL}>Parallels</dt>
												<dd className="flex flex-col gap-1">
													<Bridges unit={item.unit} />
												</dd>
											</>
										)
									)}
									{examples.length > 0 && (
										<>
											<dt className={WHY_LABEL}>Same pattern</dt>
											<dd>
												<ul className="flex flex-col gap-0.5">
													{examples.map((ex) => (
														<li key={ex.id} className="text-muted-foreground">
															<span className="text-foreground" lang={lessonLanguage()}>
																{ex.before}
																<b>{ex.answer}</b>
																{ex.after}
															</span>{" "}
															<span data-no-word-lookup="true">· {ex.translation}</span>
														</li>
													))}
												</ul>
											</dd>
										</>
									)}
									<dt className={WHY_LABEL} />
									<dd className="flex flex-col items-start gap-1.5">
										<button
											type="button"
											onClick={onAskTutor}
											disabled={askingTutor}
											data-testid="lesson-ask-tutor"
											className="inline-flex items-center gap-1.5 font-ui text-[13px] font-[550] text-ink-3 underline decoration-[var(--q-line-2)] underline-offset-[3px] hover:text-ink-2 disabled:opacity-60"
										>
											{askingTutor && <LoaderCircleIcon className="size-3.5 animate-spin" aria-hidden="true" />}
											<CapLabel>
												{askingTutor ? "Opening the tutor…" : "Still unsure? Ask the tutor (opens a chat)"}
											</CapLabel>
										</button>
										{tutorError && (
											<p className="font-prose text-[13px] text-miss" role="alert" data-testid="lesson-tutor-error">
												{tutorError}{" "}
												<SettingsLink className="underline underline-offset-2 hover:text-foreground">
													Check Settings → AI models
												</SettingsLink>
												.
											</p>
										)}
									</dd>
								</dl>
							</div>
						)}
					</div>
				)}
			</div>
		</div>
	);
}

const WHY_LABEL = "font-ui text-[12.5px] font-semibold text-ink-3 sm:pt-0.5";

/** One labeled fact chip under a right answer: a small caption and the
 *  value, so the footer scans as "Form / How common / Memory". */
function Fact({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) {
	return (
		<div className="flex items-center gap-2.5 rounded-[10px] bg-card py-1.5 pl-2.5 pr-3.5 shadow-raise">
			<span className="text-ink-3" aria-hidden="true">
				{icon}
			</span>
			<div className="min-w-0">
				<dt className="font-ui text-xs text-ink-3">{label}</dt>
				<dd className="font-prose text-sm font-medium leading-tight text-foreground">{value}</dd>
			</div>
		</div>
	);
}

// ─── End screen ─────────────────────────────────────────────────────────────

function nextLessonLabel(
	mode: Mode,
	focus: LessonFocus | undefined,
	unit: UnitId,
	nextUnit: { id: string; title: string } | null,
	warmup?: boolean,
): string {
	if (mode === "blitz") return "Go again";
	if (focus) return "Another round · 3 min";
	if (warmup) return "Full lesson · 3 min";
	if (nextUnit && nextUnit.id !== unit) return `Next: ${bareUnitTitle(nextUnit.title)} · 3 min`;
	return "Next lesson · 3 min";
}

function EndScreen({
	mode,
	focus,
	unit,
	stage,
	warmup = false,
	reps,
	score,
	practiceMs,
	recorded,
	failed,
	onAgain,
	onNext,
	retrying,
	onRetrySave,
}: {
	mode: Mode;
	focus?: LessonFocus;
	unit: UnitId;
	stage?: UnitStage;
	warmup?: boolean;
	reps: Rep[];
	score: LessonScore;
	practiceMs: number | null;
	recorded: Recorded | null;
	failed: boolean;
	onAgain: () => void;
	onNext: (unit: UnitId) => void;
	retrying: boolean;
	onRetrySave: () => void;
}) {
	const [nudgeDismissed, setNudgeDismissed] = useState(false);
	const { correct, xp, perfect } = score;
	const firstGo = reps.filter((r) => !r.item.again);
	const rightFirst = firstGo.filter((r) => firstTry(r) === "right").length;
	const accuracy = firstGo.length ? Math.round((rightFirst / firstGo.length) * 100) : 0;
	const mastery = useMemo(() => computeLessonMastery(reps), [reps]);
	const flowNudge = useMemo(
		() =>
			computeFlowNudge({
				mode,
				focus,
				unit,
				stage,
				firstTryRight: mastery.firstTryRight,
				total: mastery.total,
				missedReps: reps.filter((rep) => !rep.item.again && firstTry(rep) !== "right"),
			}),
		[mode, focus, unit, stage, mastery, reps],
	);
	const sessionMinutes = practiceMs && practiceMs >= 60_000 ? Math.max(1, Math.round(practiceMs / 60_000)) : null;
	// One line per sentence: a miss and its "once more" rep are the same item.
	const missed = firstGo.filter(
		(r, i) => firstTry(r) !== "right" && firstGo.findIndex((o) => o.item.sentence === r.item.sentence) === i,
	);
	// The score is the lesson's own and shows at once. What the server keeps
	// (streak, goal, unit progress) fills its slot when it lands; each slot
	// keeps its size until then, so nothing moves.
	const goalMet = recorded ? recorded.summary.todayXp >= recorded.summary.dailyGoal : false;
	// A Mix-ups lesson moves no unit, so it has no place on the path to show.
	const here = focus ? null : (recorded?.summary.units.find((u) => u.id === unit) ?? null);
	const pairs = new Set(reps.map((r) => r.item.pair?.id).filter(Boolean)).size;
	const wasDone = here ? unitDone(here.lessons - 1, here.accuracy) : false;
	const nextUnit = recorded ? (recorded.summary.units.find((u) => u.id === recorded.summary.next) ?? null) : null;
	const goOn = () => onNext(recorded?.summary.next ?? unit);
	const canGoOn = !!recorded || failed;
	const waiting = !recorded && !failed;

	useEffect(() => {
		const onKey = (e: KeyboardEvent) => {
			if (e.key !== "Enter" || endEnterBlocked(e)) return;
			if (mode === "blitz" || focus) {
				e.preventDefault();
				onAgain();
			} else if (canGoOn) {
				e.preventDefault();
				goOn();
			}
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	});

	const title =
		mode === "blitz"
			? recorded?.newBest
				? "New best."
				: "Time's up."
			: focus === "mixups"
				? perfect
					? "No mix-ups."
					: "Mix-ups done."
				: focus === "personal"
					? perfect
						? "Perfect plan practice."
						: "Plan practice done."
					: here?.done && !wasDone
						? "Unit complete."
						: perfect
							? "Perfect lesson."
							: "Lesson complete.";
	const where =
		mode === "blitz"
			? `${reps.length} answered in 60 seconds`
			: focus === "mixups"
				? `${pairs} ${pairs === 1 ? "pair" : "pairs"} of look-alike words`
				: focus === "personal"
					? "Built from your own mistakes"
					: here
						? whereLine(here, nextUnit)
						: recorded
							? unitInfo(unit).title
							: "";
	const unitComplete = !!here?.done && !wasDone;
	const cheers = mode === "blitz" || (!focus && !unitComplete) ? cheersFor(lessonLanguage()) : null;
	const cheer: CheerKey = mode === "blitz" ? (recorded?.newBest ? "newBest" : "timeUp") : perfect ? "perfect" : "done";
	const stamps = recorded?.newStamps ?? [];
	const split = missed.length > 0;
	const toGoal = recorded ? Math.max(0, recorded.summary.dailyGoal - recorded.summary.todayXp) : 0;
	const queued = recorded?.queued.length ?? 0;
	const enterHint = mode === "blitz" ? "to go again" : focus ? "for another round" : "for the next lesson";
	const nextLabel = nextLessonLabel(mode, focus, unit, nextUnit, warmup);

	return (
		<TaskEnd
			testId="lesson-end"
			wide={split}
			hint={
				failed && !recorded ? <NotSaved onRetry={onRetrySave} busy={retrying} /> : <EnterHint>{enterHint}</EnterHint>
			}
			actions={
				<>
					<Link href="/" className={SECONDARY}>
						Today
					</Link>
					{mode === "blitz" || focus ? (
						<button type="button" onClick={onAgain} className={PRIMARY} data-testid="lesson-next">
							{nextLabel}
						</button>
					) : (
						<button
							type="button"
							disabled={!canGoOn}
							onClick={goOn}
							className={cn(PRIMARY, "max-w-full whitespace-nowrap")}
							data-testid="lesson-next"
						>
							<span className="truncate">{nextLabel}</span>
						</button>
					)}
				</>
			}
		>
			<div className={cn("lanna-end", split && "lanna-end-split")}>
				<header className="min-w-0 [grid-area:head]">
					<p className="q-date flex items-center gap-1.5">
						<QIcon name={mode === "blitz" ? "fast" : "check"} className="text-teal" />
						{mode === "blitz"
							? "Blitz"
							: focus === "mixups"
								? "Mix-ups"
								: focus === "personal"
									? "Your plan"
									: unitInfo(unit).title}
					</p>
					<h1 className="q-hello">
						{cheers ? (
							<>
								<span lang={lessonLanguage()}>{cheers[cheer].text}</span>{" "}
								<span className="ml-1 font-ui text-[15px] font-[550] tracking-normal text-ink-2">
									{cheers[cheer].gloss}
								</span>
							</>
						) : (
							title
						)}
					</h1>
					{(where || waiting) && (
						<div className="mt-2 flex min-h-7 flex-wrap items-center gap-x-3.5 gap-y-1.5">
							<p className="q-line dim" data-testid="lesson-end-where">
								{where || (waiting && <Pulse className="h-4 w-28 align-middle" />)}
							</p>
							{mode === "lesson" && !focus && !here?.done && (here || waiting) && (
								<ol
									className="q-dots ml-0"
									aria-label={
										here
											? `${Math.min(here.lessons, LESSONS_TO_COMPLETE)} of ${LESSONS_TO_COMPLETE} lessons done`
											: undefined
									}
								>
									{Array.from({ length: LESSONS_TO_COMPLETE }, (_, i) => (
										<li
											key={i}
											className={cn(
												"h-1 w-8 rounded-full",
												!here
													? "animate-pulse motion-reduce:animate-none bg-well-2"
													: i < here.lessons
														? "bg-teal"
														: "bg-well-2",
											)}
										/>
									))}
								</ol>
							)}
						</div>
					)}
				</header>

				{/* A stamp earned by this lesson is pressed onto the page (src/core/stamps.ts). */}
				{stamps.length > 0 && <NewStamps stamps={stamps} />}

				<section
					className={cn("mt-10 [grid-area:score]", split && "lg:sticky lg:top-16 lg:self-start")}
					aria-label="Your score"
					data-testid="lesson-end-score"
				>
					<p className="flex items-baseline gap-2.5">
						<span className="font-ui text-[52px] font-semibold leading-none tracking-[-0.045em] tabular-nums text-foreground">
							{mode === "blitz" ? correct : `${accuracy}%`}
						</span>
						<span className="font-ui text-[15px] font-[550] text-ink-2">
							{mode === "blitz" ? "right" : "right the first time"}
						</span>
					</p>
					{mode !== "blitz" && <PracticeTime ms={practiceMs} how={ACTIVE_TIME_HOW} />}
					{reps.length > 0 && <RepStrip reps={reps} />}
					<Stats className="mt-7 max-w-none">
						<Stat
							label="XP"
							value={failed && !recorded ? "Not counted yet" : `+${xp}`}
							ink={failed && !recorded ? "text-ink-3" : "text-teal-2"}
						/>
						{mode === "blitz" && (
							<Stat label="Best" value={String(Math.max(recorded?.summary.bestBlitz ?? 0, correct))} />
						)}
						<Stat
							label="Today's goal"
							value={recorded ? (goalMet ? "Reached" : `${toGoal} XP to go`) : failed ? "Not counted yet" : null}
							ink={failed && !recorded ? "text-ink-3" : goalMet ? "text-teal-2" : "text-foreground"}
							icon={
								goalMet ? (
									<QIcon name="check" className="size-4" />
								) : recorded ? (
									<QPie frac={recorded.summary.todayXp / recorded.summary.dailyGoal} size={18} />
								) : undefined
							}
						/>
						<Stat
							label="Days in a row"
							value={recorded ? String(recorded.summary.streak.days) : failed ? "Not counted yet" : null}
							ink={failed && !recorded ? "text-ink-3" : undefined}
							icon={failed && !recorded ? undefined : <FlagIcon className="size-4 text-teal" strokeWidth={1.6} />}
						/>
						<Stat
							label="Added to Review"
							value={
								recorded
									? queued > 0
										? `${queued} ${queued === 1 ? "word" : "words"}`
										: "None"
									: failed
										? "Not counted yet"
										: null
							}
							ink={failed && !recorded ? "text-ink-3" : undefined}
						/>
					</Stats>
					{mode === "lesson" && mastery.repaired.length > 0 && (
						<article className="q-card mt-6" data-testid="lesson-end-mastery">
							<div className="q-card-head">
								<span>{sessionMinutes ? `What changed in ${sessionMinutes} min` : "What changed in this lesson"}</span>
								<span className="mins q-num font-[550] text-teal-2">
									+{mastery.repaired.length} {mastery.repaired.length === 1 ? "form" : "forms"} repaired
								</span>
							</div>
							<div className="px-[18px] py-4">
								<div className="grid grid-cols-2 gap-3 text-[13.5px]">
									<div>
										<p className="text-ink-3">First try</p>
										<p className="q-num mt-0.5 text-[18px] font-semibold text-foreground">
											{mastery.firstTryRight} / {mastery.total}
										</p>
									</div>
									<div>
										<p className="text-ink-3">End of lesson</p>
										<p className="q-num mt-0.5 text-[18px] font-semibold text-teal-2">
											{mastery.endRight} / {mastery.total}
										</p>
									</div>
								</div>
								<ul className="mt-4 divide-y divide-[var(--q-line)]">
									{mastery.repaired.slice(0, 3).map((repairedItem) => (
										<li key={repairedItem.id} className="flex items-start gap-2.5 py-2.5 first:pt-0 last:pb-0">
											<button
												type="button"
												onClick={() => void speak(repairedItem.sentence).catch(() => {})}
												aria-label={`Play ${repairedItem.sentence}`}
												className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-md bg-well text-ink-2 hover:text-foreground"
											>
												<Volume2Icon className="size-4" strokeWidth={1.7} />
											</button>
											<div className="min-w-0 flex-1">
												<p className="text-[14.5px] leading-snug text-ink-2" lang={lessonLanguage()}>
													{repairedItem.before}
													<b className="font-semibold text-foreground underline decoration-teal decoration-2 underline-offset-4">
														{repairedItem.answer}
													</b>
													{repairedItem.after}
												</p>
												<p className="mt-0.5 text-[12.5px] text-ink-3" data-no-word-lookup="true">
													{repairedItem.translation}
												</p>
											</div>
											<span className="q-pill shrink-0">Repaired</span>
										</li>
									))}
								</ul>
							</div>
						</article>
					)}
					{flowNudge && !nudgeDismissed && (
						<div className="q-well mt-4" data-testid="lesson-end-flow-nudge">
							<h4 className="text-[14px] font-semibold text-foreground">
								{flowNudge.kind === "steep"
									? `Steep session · ${flowNudge.accuracyPct}% first try`
									: `Smooth session · ${flowNudge.accuracyPct}% first try`}
							</h4>
							<p className="mt-1.5 text-[14px] leading-snug text-ink-2">
								{flowNudge.kind === "steep"
									? flowNudge.triggers.length > 0
										? `Misses clustered on ${flowNudge.triggers.length === 1 ? "trigger" : `${flowNudge.triggers.length} triggers`} (${flowNudge.triggers.join(", ")}). A focused 2-minute warm-up locks the cues in before another full round.`
										: "A focused 2-minute warm-up on this unit's core patterns will make the next round click faster."
									: "You handled nearly every rep on the first try. Step up the challenge so retrieval stays productive."}
							</p>
							<div className="mt-3 flex flex-wrap items-center gap-2">
								{flowNudge.kind === "steep" ? (
									<>
										<Link
											href={`/lesson?unit=${flowNudge.unit}&mode=warmup`}
											className={SECONDARY}
											data-testid="flow-nudge-warmup"
										>
											Start 2-min warm-up
										</Link>
										<button
											type="button"
											onClick={() => setNudgeDismissed(true)}
											className={QUIET}
											data-testid="flow-nudge-dismiss"
										>
											Keep normal lesson
										</button>
									</>
								) : (
									<>
										{flowNudge.canStepUp && (
											<Link
												href={`/lesson?unit=${flowNudge.unit}&stage=strong`}
												className={SECONDARY}
												data-testid="flow-nudge-step-up"
											>
												Step up to strong
											</Link>
										)}
										<Link href="/lesson?mode=blitz" className={QUIET} data-testid="flow-nudge-blitz">
											Try 60s Blitz
										</Link>
										<button
											type="button"
											onClick={() => setNudgeDismissed(true)}
											className={QUIET}
											data-testid="flow-nudge-dismiss"
										>
											Keep normal pace
										</button>
									</>
								)}
							</div>
						</div>
					)}
				</section>

				{split && (
					<section
						className="mt-12 [grid-area:list] lg:mt-10"
						aria-labelledby="lesson-worked"
						data-testid="lesson-end-worked"
						data-word-lookup-enabled="true"
					>
						<h2 id="lesson-worked" className="q-sh mb-0">
							<QIcon name="rule" />
							Not right the first time
							<small>{missed.length}</small>
						</h2>
						<p className="mt-1 font-prose text-[14px] text-ink-3">
							One square per try: the first, then the one when it came back.
						</p>
						<WorkedGroups missed={missed} reps={reps} />
					</section>
				)}
			</div>
			<SourcesNote feature="lesson" className="mt-14" />
		</TaskEnd>
	);
}

function NewStamps({ stamps }: { stamps: StampState[] }) {
	const one = stamps.length === 1 ? stamps[0] : null;
	return (
		<div
			className="mt-8 flex flex-wrap items-center gap-x-3.5 gap-y-3 [grid-area:stamp] sm:mt-0 sm:max-w-[22rem] sm:flex-nowrap sm:self-end"
			data-testid="lesson-new-stamps"
		>
			<span className="flex shrink-0" aria-hidden="true">
				{stamps.map((st, i) => (
					<span key={st.id} className={cn("flex", i > 0 && "-ml-3", i % 2 ? "rotate-3" : "-rotate-6")}>
						<StampDisc state={st} size={one ? "md" : "sm"} pressed />
					</span>
				))}
			</span>
			<div className="min-w-40 flex-1 sm:min-w-0">
				<p className="font-ui text-xs font-semibold text-teal-2">{one ? "New stamp" : `${stamps.length} new stamps`}</p>
				{one ? (
					<>
						<p className="font-ui text-[15px] font-semibold text-foreground" lang={lessonLanguage()}>
							{one.name}
						</p>
						<p className="font-ui text-[13px] text-ink-3">{one.line}</p>
					</>
				) : (
					<p className="font-ui text-sm font-semibold leading-snug text-foreground">
						{stamps.map((st, i) => (
							<span key={st.id}>
								{i > 0 && " · "}
								<span lang={lessonLanguage()} title={st.line}>
									{st.name}
								</span>
								<span className="sr-only">: {st.line}</span>
							</span>
						))}
					</p>
				)}
			</div>
		</div>
	);
}

function RepStrip({ reps }: { reps: Rep[] }) {
	const firstGo = reps.filter((r) => !r.item.again);
	const cameBack = reps.filter((r) => r.item.again);
	const backRight = cameBack.filter((r) => firstTry(r) === "right").length;
	const keys = (["right", "almost", "missed"] as const)
		.map((kind) => ({ kind, n: firstGo.filter((r) => firstTry(r) === kind).length }))
		.filter((k) => k.n > 0);
	const step = Math.min(14, 280 / reps.length);
	const tiles = (group: Rep[], offset: number) => (
		<ol
			className={cn("flex h-7 min-w-0", reps.length > 24 ? "gap-px" : "gap-[3px]")}
			style={{ flex: `${group.length} 1 0` }}
		>
			{group.map((r, i) => (
				<li key={i} className="flex-1">
					<Mark
						kind={firstTry(r)}
						className="lanna-tile h-full rounded-[3px]"
						style={{ animationDelay: `${Math.round((offset + i) * step)}ms` }}
					/>
				</li>
			))}
		</ol>
	);
	return (
		<figure className="mt-5" data-testid="lesson-end-strip">
			<div className="flex gap-2.5" aria-hidden="true">
				{tiles(firstGo, 0)}
				{cameBack.length > 0 && tiles(cameBack, firstGo.length)}
			</div>
			<figcaption className="mt-2.5 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 font-ui text-[12.5px] text-ink-3">
				<span className="flex flex-wrap items-center gap-x-3.5 gap-y-1">
					{keys.map((k) => (
						<span key={k.kind} className="flex items-center gap-1.5">
							<Mark kind={k.kind} className="size-2.5 shrink-0 rounded-[2px]" />
							<CapLabel>
								{k.n} {k.kind}
							</CapLabel>
						</span>
					))}
				</span>
				{cameBack.length > 0 && (
					<span>
						Came back: {backRight} of {cameBack.length} right
					</span>
				)}
			</figcaption>
		</figure>
	);
}

/** How well the review deck knows this word, in one phrase. */
function knownLine(known: LessonItem["known"]): string | undefined {
	if (!known) return "not in review yet";
	if (known.state === "new" || known.reps === 0) return "new in review";
	const days = Math.round((Date.parse(known.due) - Date.now()) / 86_400_000);
	const when = days <= 0 ? "due now" : days === 1 ? "back tomorrow" : `back in ${days} days`;
	return known.state === "learning" ? `learning · ${when}` : `known · ${when}`;
}

/** The line under the end-screen heading (the unit is named above it):
 *  lesson N of 3, or the unit is done and here is what follows. */
function whereLine(
	here: { title: string; lessons: number; done: boolean; accuracy: number | null },
	next: { id: UnitId; title: string } | null,
): string {
	if (!here.done)
		return `Lesson ${Math.min(here.lessons, LESSONS_TO_COMPLETE)} of ${LESSONS_TO_COMPLETE}${next && next.title !== here.title ? ` · Up next: ${next.title}` : ""}`;
	if (here.lessons === LESSONS_TO_COMPLETE || !next || next.title === here.title)
		return `${here.title} is done · ${here.lessons} lessons`;
	return `${here.title} is done. Up next: ${next.title}`;
}

type WorkedFate = "again" | "once" | "fixed";

const WORKED_GROUPS: Array<{ fate: WorkedFate; label: string }> = [
	{ fate: "again", label: "Missed again when it came back" },
	{ fate: "once", label: "Missed, not asked again" },
	{ fate: "fixed", label: "Right when it came back" },
];

function WorkedGroups({ missed, reps }: { missed: Rep[]; reps: Rep[] }) {
	const rows = missed.map((rep) => {
		const back = reps.find((o) => o.item.again && o.item.sentence === rep.item.sentence);
		const fate: WorkedFate = !back ? "once" : firstTry(back) === "missed" ? "again" : "fixed";
		return { rep, back, fate };
	});
	return (
		<div className="mt-5 flex flex-col gap-7">
			{WORKED_GROUPS.map(({ fate, label }) => {
				const group = rows.filter((r) => r.fate === fate);
				if (group.length === 0) return null;
				return (
					<div key={fate} data-testid={`lesson-worked-${fate}`}>
						<p
							className={cn(
								"flex items-center gap-2 font-ui text-[13px] font-[550]",
								fate === "again" ? "text-miss" : fate === "fixed" ? "text-teal-2" : "text-ink-2",
							)}
						>
							{label}
							<span className="font-[450] text-ink-3 tabular-nums">{group.length}</span>
						</p>
						<ul className="mt-1.5 divide-y divide-[var(--q-line)] border-t border-[var(--q-line)]">
							{group.map((r) => (
								<WorkedRow key={r.rep.item.id} rep={r.rep} back={r.back} />
							))}
						</ul>
					</div>
				);
			})}
		</div>
	);
}

function WorkedRow({ rep, back }: { rep: Rep; back: Rep | undefined }) {
	const { item, verdict, given } = rep;
	const target = lessonLanguage();
	const answerLang = item.kind === "meaning" || item.task?.kind === "grid" ? undefined : target;
	const firstAnswer = rep.first?.verdict === "wrong" ? rep.first.given : "";
	const quoted = (text: string, ink: string) => (
		<span className={cn("font-medium", ink)} lang={answerLang}>
			“{text}”
		</span>
	);
	const attempt =
		verdict === "wrong" ? (
			given ? (
				<>
					{item.kind === "meaning" || item.kind === "choose"
						? "You picked"
						: item.kind === "build"
							? "You built"
							: "You wrote"}{" "}
					{quoted(given, "text-miss")}
				</>
			) : null
		) : verdict === "accents" ? (
			<>Accents off: {quoted(given, "text-ink-2")}</>
		) : rep.first?.peeked ? (
			"Right with help"
		) : firstAnswer ? (
			<>Right on the second try, after {quoted(firstAnswer, "text-miss")}</>
		) : (
			"Right with help"
		);
	const history = `First try ${firstTry(rep)}${back ? `, ${firstTry(back)} when it came back` : ""}`;
	return (
		<li className="grid grid-cols-[1.75rem_minmax(0,1fr)_auto] items-start gap-x-3 py-3">
			<span className="mt-1 flex gap-[3px]" role="img" aria-label={history} title={history}>
				<Mark kind={firstTry(rep)} className="h-4 w-2.5 rounded-[2px]" />
				{back && <Mark kind={firstTry(back)} className="h-4 w-2.5 rounded-[2px]" />}
			</span>
			<div className="min-w-0">
				<p
					className="font-prose text-[17px] font-medium leading-snug tracking-[-0.008em] text-foreground"
					lang={target}
				>
					{item.before}
					<b className="rounded-[4px] bg-[var(--q-teal-wash)] px-0.5 font-semibold text-teal-2 [box-decoration-break:clone]">
						{item.pair ? (item.form ?? item.answer) : item.answer}
					</b>
					{item.after}
				</p>
				<p data-no-word-lookup="true" className="mt-0.5 font-prose text-[14.5px] leading-snug text-ink-3">
					{item.translation}
				</p>
				{attempt && (
					<p data-no-word-lookup="true" className="mt-1 font-ui text-[12.5px] text-ink-3">
						{attempt}
					</p>
				)}
			</div>
			<button
				type="button"
				onClick={() => void speak(item.sentence)}
				className="lanna-press -mr-1.5 flex size-8 items-center justify-center rounded-full text-ink-3 hover:bg-well hover:text-ink-2 pointer-coarse:size-11"
				aria-label={`Play: ${item.sentence}`}
				title="Play"
			>
				<Volume2Icon className="size-4" strokeWidth={1.6} />
			</button>
		</li>
	);
}
