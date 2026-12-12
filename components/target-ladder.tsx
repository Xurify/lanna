"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Volume2Icon } from "lucide-react";
import {
	belongsToLayoutAccent,
	compareAnswer,
	type TargetLadderActionKind,
	type TargetLadderKind,
	type TargetLadderRungView,
	type TargetLadderView,
	type TargetLadderWarmupWord,
} from "@/src/core";
import { QCheck, QIcon } from "@/components/quiet/icon";
import { CapLabel } from "@/components/ui/cap-label";
import { Input } from "@/components/ui/input";
import { speak, useActiveLanguage } from "@/components/speech";
import { cn } from "@/lib/utils";

interface TargetLadderProps {
	initial?: TargetLadderView | null;
	kind?: TargetLadderKind;
	targetId?: string;
	onAction?: (actionKind: TargetLadderActionKind, rung: TargetLadderRungView, baseline: boolean) => void;
	className?: string;
}

function pctLabel(coverage: number | undefined): string {
	return `${Math.round((coverage ?? 0) * 100)}%`;
}

function maskedExample(word: TargetLadderWarmupWord): string {
	if (!word.example) return "";
	const escaped = word.lemma.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
	return word.example.replace(new RegExp(escaped, "i"), "_____");
}

export function InlineWarmupCheck({
	words,
	onFinish,
	onCancel,
	busy,
}: {
	words: TargetLadderWarmupWord[];
	onFinish: (right: number, missedWords: string[]) => void;
	onCancel: () => void;
	busy: boolean;
}) {
	const lang = useActiveLanguage();
	const tag = lang?.tag ?? "sk-SK";
	const [index, setIndex] = useState(0);
	const [draft, setDraft] = useState("");
	const [checked, setChecked] = useState<"exact" | "accents" | "wrong" | null>(null);
	const [rightCount, setRightCount] = useState(0);
	const [missed, setMissed] = useState<string[]>([]);

	const current = words[index];
	if (!current) return null;
	const example = maskedExample(current);

	const submitAnswer = () => {
		if (checked) return;
		const verdict = compareAnswer(current.lemma, draft, tag);
		setChecked(verdict);
		if (verdict === "exact") {
			setRightCount((count) => count + 1);
		} else {
			setMissed((list) => [...list, current.lemma]);
		}
		void speak(current.lemma).catch(() => {});
	};

	const advance = () => {
		const nextIndex = index + 1;
		if (nextIndex >= words.length) {
			onFinish(rightCount, missed);
			return;
		}
		setIndex(nextIndex);
		setDraft("");
		setChecked(null);
	};

	return (
		<div className="mt-3 rounded-[10px] bg-well p-3.5" data-testid="target-ladder-warmup">
			<div className="flex items-center justify-between gap-2 text-[12.5px] text-ink-3">
				<span>
					Word {index + 1} of {words.length}
				</span>
				<button type="button" onClick={onCancel} className="text-[12.5px] font-[550] text-ink-3 hover:text-foreground">
					Close
				</button>
			</div>
			<div className="mt-2 flex items-center gap-2">
				<button
					type="button"
					disabled={!checked}
					hidden={!checked}
					onClick={() => void speak(current.lemma).catch(() => {})}
					aria-label="Play answer"
					className="grid size-8 shrink-0 place-items-center rounded-md bg-card text-ink-2 hover:text-foreground"
				>
					<Volume2Icon className="size-4" strokeWidth={1.7} />
				</button>
				<div className="min-w-0">
					<p className="text-[15px] font-[550] text-foreground">{current.gloss}</p>
					{example && (
						<p className="mt-0.5 text-[13px] text-ink-2" lang={lang?.code}>
							{example}
						</p>
					)}
				</div>
			</div>
			<form
				className="mt-3 flex flex-wrap items-center gap-2"
				onSubmit={(event) => {
					event.preventDefault();
					if (checked) advance();
					else if (draft.trim()) submitAnswer();
				}}
			>
				<Input
					value={draft}
					onChange={(event) => setDraft(event.target.value)}
					onKeyDown={(event) => {
						if (belongsToLayoutAccent(event.nativeEvent)) return;
					}}
					disabled={checked !== null || busy}
					placeholder={`Type in ${lang?.english ?? "the language"}`}
					aria-label={`Recall ${current.gloss}`}
					className="h-11 min-w-[180px] flex-1 bg-card px-3 text-[15px]"
					data-testid="target-ladder-warmup-input"
				/>
				{checked === null ? (
					<>
						<button
							type="submit"
							disabled={!draft.trim() || busy}
							className="q-btn primary !h-11"
							data-testid="target-ladder-warmup-check"
						>
							Check
						</button>
						<button
							type="button"
							disabled={busy}
							onClick={() => {
								setChecked("wrong");
								setMissed((list) => [...list, current.lemma]);
								void speak(current.lemma).catch(() => {});
							}}
							className="q-btn ghost !h-11"
						>
							I don&apos;t know
						</button>
					</>
				) : (
					<button type="submit" disabled={busy} className="q-btn primary !h-11" data-testid="target-ladder-warmup-next">
						{index + 1 >= words.length ? "Finish check" : "Next word"}
					</button>
				)}
			</form>
			{checked !== null && (
				<p
					className={cn("mt-2 text-[13.5px] font-[550]", checked === "wrong" ? "text-miss" : "text-teal-2")}
					data-testid="target-ladder-warmup-verdict"
				>
					{checked === "exact"
						? `Right: ${current.lemma}`
						: checked === "accents"
							? `Close — check accents: ${current.lemma}`
							: `Answer: ${current.lemma}`}
				</p>
			)}
		</div>
	);
}

export function TargetLadder({ initial, kind, targetId, onAction, className }: TargetLadderProps) {
	const router = useRouter();
	const [error, setError] = useState(false);
	const [ladder, setLadder] = useState<TargetLadderView | null>(initial ?? null);
	const [warmupOpen, setWarmupOpen] = useState(false);
	const [busy, setBusy] = useState(false);

	useEffect(() => {
		if (initial !== undefined) setLadder(initial);
	}, [initial]);

	useEffect(() => {
		if (!kind) return;
		let stale = false;
		const refresh = () => {
			const params = new URLSearchParams({ kind, tz: String(new Date().getTimezoneOffset()) });
			if (targetId) params.set("id", targetId);
			void fetch(`/api/target-ladder?${params.toString()}`)
				.then((response) => (response.ok ? (response.json() as Promise<{ ladder: TargetLadderView | null }>) : null))
				.then((body) => {
					if (body && !stale) setLadder(body.ladder);
				})
				.catch(() => {});
		};
		refresh();
		window.addEventListener("ladder-progress", refresh);
		return () => {
			stale = true;
			window.removeEventListener("ladder-progress", refresh);
		};
	}, [initial, kind, targetId]);

	if (!ladder) return null;

	const completeRung = async (day: number, missedWords?: string[]) => {
		setError(false);
		setBusy(true);
		try {
			const response = await fetch("/api/target-ladder", {
				method: "POST",
				headers: { "content-type": "application/json" },
				body: JSON.stringify({
					action: missedWords ? "practice" : "skip",
					practice: "inline-recall",
					kind: ladder.kind,
					targetId: ladder.targetId,
					day,
					missedWords,
					tz: new Date().getTimezoneOffset(),
				}),
			});
			if (!response.ok) throw Error();
			const body = (await response.json()) as { ladder: TargetLadderView | null };
			setLadder(body.ladder);
			setWarmupOpen(false);
		} catch {
			setError(true);
		} finally {
			setBusy(false);
		}
	};

	const triggerRung = (rung: TargetLadderRungView) => {
		if (rung.actionKind === "inline-recall") {
			setWarmupOpen(true);
			return;
		}
		if (onAction) {
			onAction(rung.actionKind, rung, !!ladder.dayOneComprehension);
			return;
		}
		if (rung.href) {
			const params = new URLSearchParams({ ladder: ladder.targetId, step: String(rung.day) });
			router.push(rung.href + (rung.href.includes("?") ? "&" : "?") + params);
		}
	};

	const doneCount = ladder.rungs.filter((rung) => rung.status === "done").length;

	return (
		<section className={cn("mt-6", className)} data-testid="target-ladder" aria-label="Five-day target ladder">
			<div className="flex flex-wrap items-center justify-between gap-2">
				<h2 className="text-[16px] font-semibold tracking-[-0.012em] text-foreground">
					5-day ladder · {ladder.kind === "watch" ? "Watch" : "Speak"} target
				</h2>
				<span className="q-pill q-num">
					{ladder.allDone
						? `${doneCount} practiced · ${5 - doneCount} skipped`
						: `Day ${ladder.activeDay} of 5 · ${ladder.todayMinutes} min today`}
				</span>
			</div>
			<p className="mt-1 text-[13.5px] text-ink-2">{ladder.title}</p>

			<div className="q-well mt-3 flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-[13px]">
				<span className="font-[550] text-ink-2">Progress from Day 1 baseline</span>
				<span className="q-num font-semibold text-foreground" data-testid="target-ladder-baseline">
					{ladder.kind === "watch"
						? `${pctLabel(ladder.baselineCoverage)} → ${pctLabel(ladder.currentCoverage)} known words`
						: `${doneCount} of 5 rungs complete`}
				</span>
			</div>

			{ladder.allDone && ladder.dayOneComprehension && ladder.dayFiveComprehension && (
				<div
					className="mt-2 rounded-[10px] border border-[var(--q-teal-line)] bg-teal-wash px-4 py-2.5 text-[13px] text-teal-2"
					data-testid="target-ladder-comparison"
				>
					Clips you marked understood on first listen · Day 1 {ladder.dayOneComprehension.right}/
					{ladder.dayOneComprehension.total} → Day 5 {ladder.dayFiveComprehension.right}/
					{ladder.dayFiveComprehension.total}
				</div>
			)}

			{error && <p role="alert">Couldn’t save progress. Try again.</p>}
			<ol className="relative mt-4 pl-9">
				<span aria-hidden="true" className="absolute bottom-5 top-0 left-[11px] w-0.5 bg-[var(--q-line-2)]" />
				{ladder.rungs.map((rung) => {
					const active = rung.status === "active" && !ladder.allDone;
					const done = rung.status === "done";
					return (
						<li
							key={rung.day}
							className={cn("relative", active ? "my-2.5" : "py-1.5")}
							data-testid={`ladder-rung-${rung.day}`}
						>
							<span
								aria-hidden="true"
								className={cn(
									"absolute grid place-items-center rounded-full",
									active
										? "top-5 left-[-30px] size-3.5 bg-teal ring-4 ring-[var(--q-teal-wash)]"
										: done
											? "top-[11px] left-[-31px] size-3.5 bg-teal"
											: "top-[13px] left-[-29px] size-2.5 border-2 border-[var(--q-box)] bg-background",
								)}
							>
								{done && <QCheck className="size-2.5 [fill:none] [stroke:var(--q-on-teal)] [stroke-width:3]" />}
							</span>

							{active ? (
								<article className="q-card px-[18px] py-4" data-testid="target-ladder-active">
									<div className="flex flex-wrap items-center justify-between gap-2 text-[12.5px] text-ink-3">
										<span className="font-semibold text-teal-2">Day {rung.day} of 5</span>
										<span className="q-num">{rung.minutes} min</span>
									</div>
									<h3 className="mt-1 text-[17px] font-semibold tracking-[-0.015em] text-foreground">{rung.title}</h3>
									<p className="mt-1 text-[14px] leading-snug text-ink-2">{rung.subtitle}</p>
									{!warmupOpen && (
										<div className="mt-3.5 flex flex-wrap items-center gap-2">
											<button
												type="button"
												disabled={busy}
												onClick={() => triggerRung(rung)}
												className="q-btn primary"
												data-testid="target-ladder-start"
											>
												<CapLabel>Start · {rung.minutes} min</CapLabel>
											</button>
											{rung.actionKind !== "watch-sample" &&
												rung.actionKind !== "inline-recall" &&
												ladder.warmupWords.length > 0 && (
													<button
														type="button"
														disabled={busy}
														onClick={() => setWarmupOpen(true)}
														className="q-btn sec"
														data-testid="target-ladder-open-recap"
													>
														2-min recap ({ladder.warmupWords.length})
													</button>
												)}
											<button
												type="button"
												disabled={busy}
												onClick={() => void completeRung(rung.day)}
												className="q-btn ghost"
												data-testid="target-ladder-skip"
											>
												Skip this step
											</button>
										</div>
									)}
									{warmupOpen && ladder.warmupWords.length > 0 && (
										<InlineWarmupCheck
											words={ladder.warmupWords}
											busy={busy}
											onCancel={() => setWarmupOpen(false)}
											onFinish={(_right, missedWords) => {
												if (rung.actionKind === "inline-recall") {
													void completeRung(rung.day, missedWords);
												} else {
													setWarmupOpen(false);
												}
											}}
										/>
									)}
								</article>
							) : (
								<div className="flex items-baseline gap-3 py-1">
									<div className="min-w-0 flex-1">
										<p
											className={cn(
												"text-[14.5px]",
												done ? "text-ink-2 line-through decoration-[var(--q-dash)]" : "text-ink-2",
											)}
										>
											Day {rung.day}: {rung.title}
										</p>
										{rung.completedNote && <p className="text-[12.5px] text-teal-2">{rung.completedNote}</p>}
									</div>
									<span className="q-num shrink-0 text-[12px] text-ink-3">{rung.minutes} min</span>
									{done && <QIcon name="check" className="size-3.5 shrink-0 text-teal-2" />}
								</div>
							)}
						</li>
					);
				})}
			</ol>
		</section>
	);
}
