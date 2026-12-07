"use client";
import { useEffect, useRef, useState } from "react";
import { SnailIcon, Volume2Icon } from "lucide-react";
import { cn } from "@/lib/utils";
import { DiacriticBar } from "@/components/diacritic-bar";
import { speak, useActiveLanguage } from "@/components/speech";
import { sfx } from "@/components/lesson/sound";
import type { QIconName } from "@/components/quiet/icon-paths";
import { OptionTile, PracticeCard } from "@/components/task-frame";
import { HelpLadder, PictureBox, WordCard } from "@/components/lesson/rep-panel";
import {
	belongsToLayoutAccent,
	caseOfUnit,
	compareAnswer,
	formContrast,
	formSlip,
	gradeListen,
	sameSentence,
	unheardWord,
	unitInfo,
	type LessonItem,
	type LessonPlan,
	type RepVerdict,
	lessonLanguage,
	helpSteps,
	pictureFor,
	translationAroundPicture,
	type HelpStep,
	type WordPicture,
} from "@/src/core";
import { TaskGrid, type Rep, kindLabel, REP_FORM } from "./lesson-shared";

/** From the practiced stage on, a type or choose rep hides the English
 *  until the answer: the Slovak sentence has to be parsed to know the
 *  form (parsing at speed is the gap the lessons found), and the
 *  dictionary-form chip is cue enough. A relearn rep and a new unit keep
 *  it (docs/research/desirable-difficulties.md). */
export function hidesMeaning(stage: LessonPlan["stage"], item: LessonItem): boolean {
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

export function RepView({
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
