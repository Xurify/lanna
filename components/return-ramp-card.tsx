"use client";

import type { ReturnRampView } from "@/src/core";
import { QIcon } from "@/components/quiet/icon";
import { CapLabel } from "@/components/ui/cap-label";
import { cn } from "@/lib/utils";

export function ReturnRampCard({
	ramp,
	busy = false,
	onDismiss,
	onAdjust,
}: {
	ramp: ReturnRampView;
	busy?: boolean;
	onDismiss: () => void;
	onAdjust: (action: "advance" | "repeat") => void;
}) {
	const heading =
		ramp.reason === "return"
			? `Back on the trail · Day ${ramp.day} of ${ramp.totalDays}`
			: `Starting steady · Day ${ramp.day} of ${ramp.totalDays}`;
	const carryNote =
		ramp.clearedCarryOver > 0
			? ` · cleared ${ramp.clearedCarryOver} older ${ramp.clearedCarryOver === 1 ? "task" : "tasks"}`
			: "";
	const subline =
		ramp.reason === "return"
			? `${ramp.gapDays} ${ramp.gapDays === 1 ? "day" : "days"} away${carryNote} · ${ramp.todayMinutes} min today, back to ${ramp.goalMinutes} min.`
			: `${ramp.todayMinutes} min today, building to ${ramp.goalMinutes} min.`;

	return (
		<article className="q-card mb-4 px-[18px] py-3.5" data-testid="return-ramp-card">
			<div className="flex flex-wrap items-center justify-between gap-2">
				<h3 className="text-[15px] font-semibold tracking-[-0.01em] text-foreground">{heading}</h3>
				<button
					type="button"
					disabled={busy}
					onClick={onDismiss}
					data-testid="return-ramp-dismiss"
					className="lanna-press inline-flex items-center text-[12.5px] font-[550] text-ink-3 underline decoration-[var(--q-dash)] underline-offset-2 hover:text-foreground disabled:opacity-50 pointer-coarse:-my-2.5 pointer-coarse:min-h-11"
				>
					Use full {ramp.goalMinutes} min plan
				</button>
			</div>
			<p className="mt-1 text-[13.5px] leading-snug text-ink-2">{subline}</p>
			<ol className="mt-3 grid grid-cols-5 gap-1.5" aria-label="Five-day ramp">
				{ramp.rungs.map((minutes, index) => {
					const step = index + 1;
					const done = step < ramp.day || (step === ramp.day && ramp.todayDone);
					const active = step === ramp.day && !ramp.todayDone;
					return (
						<li
							key={step}
							aria-current={step === ramp.day ? "step" : undefined}
							className={cn(
								"q-num flex h-8 items-center justify-center gap-1 rounded-[8px] border text-[12.5px]",
								active && "border-teal bg-teal-wash font-semibold text-teal-2",
								done && "border-[var(--q-teal-line)] bg-teal-wash/60 font-[550] text-teal-2",
								!active && !done && "border-[var(--q-line)] bg-well text-ink-3",
							)}
						>
							{done && <QIcon name="check" className="size-3 shrink-0" />}
							<CapLabel>{minutes}m</CapLabel>
						</li>
					);
				})}
			</ol>
			{ramp.adjustment === "held" && <p className="mt-2 text-sm">Same pace next time.</p>}
			{ramp.adjustment === "repeat" && (
				<button className="q-btn ghost mt-2" type="button" disabled={busy} onClick={() => onAdjust("repeat")}>
					Repeat {ramp.todayMinutes} min next time
				</button>
			)}
			{ramp.adjustment === "advance" && (
				<button className="q-btn ghost mt-2" type="button" disabled={busy} onClick={() => onAdjust("advance")}>
					Keep going to {ramp.rungs[ramp.day]} min today
				</button>
			)}
		</article>
	);
}
