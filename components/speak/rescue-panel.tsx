"use client";

import { cn } from "@/lib/utils";
import { QUIET, SMALL } from "@/components/ui/learn-buttons";
import { RESCUE_COST, RESCUE_MOVES, rescueStartCost, type LiveRescueMove, type RescueMoveId } from "@/src/core";

export interface RescueOpened {
	started: RescueMoveId[];
	shown: RescueMoveId[];
}

/** The moves for getting unstuck during a live talk: the name first, then the start and the whole line for XP. */
export function RescuePanel({
	moves,
	opened,
	lang,
	onStart,
	onShow,
}: {
	moves: LiveRescueMove[];
	opened: RescueOpened;
	lang?: string;
	onStart: (id: RescueMoveId) => void;
	onShow: (id: RescueMoveId) => void;
}) {
	return (
		<section
			className="speak-in mt-4 rounded-xl bg-well px-4 py-3"
			aria-labelledby="live-rescue"
			data-testid="live-rescue"
		>
			<h2 id="live-rescue" className="font-ui text-[11px] font-[550] text-ink-3">
				Stuck? Pick a move and find the words yourself
			</h2>
			<ul className="mt-2 flex flex-col divide-y divide-line">
				{moves.map((move) => {
					const about = RESCUE_MOVES.find((m) => m.id === move.move)!;
					const started = opened.started.includes(move.move);
					const shown = opened.shown.includes(move.move);
					const startCost = rescueStartCost(move.support);
					return (
						<li
							key={move.move}
							className="flex flex-col gap-1 py-2.5 sm:flex-row sm:items-start sm:justify-between sm:gap-3"
							data-testid={`rescue-${move.move}`}
						>
							<div className="min-w-0">
								<p className="font-ui text-[13px] font-[600] text-foreground">{about.name}</p>
								<p className="font-prose text-[13px] text-ink-3">
									{about.when}
									{move.support === "name" && " You have said this on your own lately."}
								</p>
								{(started || shown) && (
									<p className="speak-in mt-1 font-prose text-[15px] text-foreground">
										<span lang={lang}>{shown ? move.text : move.start}</span>
										{shown && <span className="ml-2 text-[13px] text-ink-3">{move.en}</span>}
									</p>
								)}
							</div>
							<div className="-ml-3 flex shrink-0 flex-wrap gap-1 empty:hidden sm:ml-0">
								{!started && !shown && (
									<button
										type="button"
										className={cn(QUIET, SMALL)}
										onClick={() => onStart(move.move)}
										data-testid={`rescue-start-${move.move}`}
									>
										Start · {startCost} XP
									</button>
								)}
								{move.support === "whole" && !shown && (
									<button
										type="button"
										className={cn(QUIET, SMALL)}
										onClick={() => onShow(move.move)}
										data-testid={`rescue-show-${move.move}`}
									>
										{started
											? `The rest · ${RESCUE_COST.whole - RESCUE_COST.start} XP`
											: `Whole line · ${RESCUE_COST.whole} XP`}
									</button>
								)}
							</div>
						</li>
					);
				})}
			</ul>
		</section>
	);
}
