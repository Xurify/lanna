"use client";
import { useContext, useMemo, useState } from "react";
import {
	BookmarkCheckIcon,
	BookmarkIcon,
	BrainIcon,
	ChartColumnIcon,
	ChevronDownIcon,
	LoaderCircleIcon,
	WholeWordIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { CapLabel } from "@/components/ui/cap-label";
import { IconSwap } from "@/components/ui/icon-swap";
import { PRIMARY, SECONDARY } from "@/components/ui/learn-buttons";
import { useActiveLanguage } from "@/components/speech";
import { VerdictDisc } from "@/components/task-frame";
import { SettingsLink } from "@/components/settings/settings-link";
import { Bridges, BridgesContext } from "@/components/lesson/bridges";
import {
	diacriticSlips,
	rankLabel,
	unitBridges,
	unitInfo,
	type LessonItem,
	lessonLanguage,
	praiseFor,
} from "@/src/core";
import { GrammarExplain, type Rep, LESSON_COLUMN, WHY_LABEL, Fact, knownLine } from "./lesson-shared";

// ─── Feedback ───────────────────────────────────────────────────────────────

export function FeedbackSheet({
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
