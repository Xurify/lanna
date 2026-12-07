"use client";

import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import { QUIET, SECONDARY, SMALL } from "@/components/ui/learn-buttons";
import { rescueAnswerSays, type LiveRescueMove } from "@/src/core";

type Outcome = "right" | "missed";

/** Before the call: the English for each way out of being stuck, and the learner types it in the language. */
export function RescueDrill({ moves, lang }: { moves: LiveRescueMove[]; lang?: string }) {
	const [open, setOpen] = useState(false);
	const [queue, setQueue] = useState<LiveRescueMove[]>(moves);
	const [at, setAt] = useState(0);
	const [answer, setAnswer] = useState("");
	const [hinted, setHinted] = useState(false);
	const [outcome, setOutcome] = useState<Outcome | null>(null);
	const [firstTry, setFirstTry] = useState(0);
	const field = useRef<HTMLInputElement>(null);
	const next = useRef<HTMLButtonElement>(null);

	const move = open ? queue[at] : undefined;
	const done = open && !move;

	useEffect(() => {
		if (!open) return;
		if (outcome) next.current?.focus();
		else field.current?.focus();
	}, [open, outcome, at]);

	if (moves.length === 0) return null;

	const restart = () => {
		setQueue(moves);
		setAt(0);
		setAnswer("");
		setHinted(false);
		setOutcome(null);
		setFirstTry(0);
		setOpen(true);
	};

	const settle = (result: Outcome) => {
		setOutcome(result);
		const retry = result === "missed" || hinted;
		const firstPass = at < moves.length;
		if (retry && firstPass) setQueue((q) => [...q, move!]);
		if (!retry && firstPass) setFirstTry((n) => n + 1);
	};

	const advance = () => {
		setAt((i) => i + 1);
		setAnswer("");
		setHinted(false);
		setOutcome(null);
	};

	return (
		<section className="mt-10 rounded-xl bg-well px-4 py-4" aria-labelledby="rescue-drill" data-testid="rescue-drill">
			<div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
				<h2 id="rescue-drill" className="font-ui text-[15px] font-[600] text-foreground">
					When you get stuck
				</h2>
				{!open && (
					<button type="button" className={cn(SECONDARY, SMALL)} onClick={restart} data-testid="rescue-drill-start">
						Practise {moves.length} phrases
					</button>
				)}
			</div>
			{!open && (
				<p className="mt-1 font-prose text-[14px] text-ink-3">
					How to ask for a word, ask them to repeat, or buy a second. Say them in the call and the Stuck? help steps
					back.
				</p>
			)}

			{move && (
				<form
					className="mt-3"
					onSubmit={(e) => {
						e.preventDefault();
						if (outcome) advance();
						else if (answer.trim()) settle(rescueAnswerSays(answer, move) ? "right" : "missed");
					}}
				>
					<label htmlFor="rescue-drill-answer" className="block font-prose text-[17px] text-foreground">
						{move.en}
					</label>
					<p className="mt-0.5 font-ui text-[12px] text-ink-3">
						{Math.min(at + 1, queue.length)} of {queue.length}
					</p>
					<Input
						id="rescue-drill-answer"
						ref={field}
						lang={lang}
						autoComplete="off"
						autoCapitalize="off"
						spellCheck={false}
						className="mt-3 h-11 bg-card font-prose text-[16px] md:text-[16px]"
						placeholder={hinted ? move.start : undefined}
						value={answer}
						disabled={!!outcome}
						onChange={(e) => setAnswer(e.target.value)}
						data-testid="rescue-drill-answer"
					/>
					{outcome && (
						<p className="speak-in mt-2 font-prose text-[15px]" role="status" data-testid="rescue-drill-outcome">
							<span className={outcome === "right" ? "text-teal-2" : "text-ink-2"}>
								{outcome === "right" ? "Yes: " : "Say: "}
							</span>
							<span lang={lang} className="text-foreground">
								{move.text}
							</span>
						</p>
					)}
					<div className="mt-3 flex flex-wrap items-center gap-1">
						{outcome ? (
							<button ref={next} type="submit" className={cn(SECONDARY, SMALL)} data-testid="rescue-drill-next">
								Next
							</button>
						) : (
							<>
								<button type="submit" className={cn(SECONDARY, SMALL)} disabled={!answer.trim()}>
									Check
								</button>
								{!hinted && (
									<button type="button" className={cn(QUIET, SMALL)} onClick={() => setHinted(true)}>
										Show the start
									</button>
								)}
								<button type="button" className={cn(QUIET, SMALL)} onClick={() => settle("missed")}>
									I don’t know
								</button>
							</>
						)}
					</div>
				</form>
			)}

			{done && (
				<div
					className="mt-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1"
					data-testid="rescue-drill-done"
				>
					<p className="font-prose text-[14px] text-ink-2">
						{firstTry} of {moves.length} on the first try. Now use them in the call.
					</p>
					<button type="button" className={cn(QUIET, SMALL)} onClick={restart}>
						Again
					</button>
				</div>
			)}
		</section>
	);
}
