"use client";

import type { ReturnRampView } from "@/src/core";
import { QIcon } from "@/components/quiet/icon";
import { CapLabel } from "@/components/ui/cap-label";
import { cn } from "@/lib/utils";

export function ReturnRampCard({
	ramp,
	language,
	busy = false,
	onDismiss,
	onAdjust,
}: {
	ramp: ReturnRampView;
	language?: string;
	busy?: boolean;
	onDismiss: () => void;
	onAdjust: (action: "advance" | "repeat") => void;
}) {
	const pace = ramp.reason === "return" ? "Return plan" : "Starter plan";
	const carryNote =
		ramp.clearedCarryOver > 0
			? ` · cleared ${ramp.clearedCarryOver} older ${ramp.clearedCarryOver === 1 ? "task" : "tasks"}`
			: "";
	const subline =
		ramp.reason === "return"
			? `${ramp.gapDays} ${ramp.gapDays === 1 ? "day" : "days"} away${carryNote} · ${ramp.todayMinutes} min today, back to ${ramp.goalMinutes} min.`
			: `${ramp.todayMinutes} min today, building to ${ramp.goalMinutes} min.`;

	return (
		<details className="group mt-2 text-sm text-ink-2" data-testid="return-ramp-card" open={Boolean(ramp.adjustment)}>
			<summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-md text-[13px] hover:text-foreground">
				<QIcon name="chart" className="shrink-0" />
				<CapLabel className="font-medium">
					{language ? `${language} · ` : ""}
					{pace}
				</CapLabel>
				<CapLabel className="ml-auto">
					Day {ramp.day} of {ramp.totalDays}
				</CapLabel>
				<QIcon name="chev" className="shrink-0 motion-safe:transition-transform group-open:rotate-90" />
			</summary>
			<div className="rounded-lg bg-well p-4">
				<p className="text-sm leading-snug">{subline}</p>
				<ol className="mt-4 grid grid-cols-5 gap-1.5" aria-label="Five-day ramp">
					{ramp.rungs.map((minutes, index) => (
						<li
							key={index}
							aria-current={index + 1 === ramp.day ? "step" : undefined}
							className={cn("q-num text-center text-[13px]", index + 1 === ramp.day && "font-semibold text-teal-2")}
						>
							<span
								className={cn("mb-2 block h-1 rounded-full", index < ramp.day ? "bg-teal" : "bg-[var(--q-line-2)]")}
							/>
							{minutes} min
						</li>
					))}
				</ol>
				<button
					type="button"
					disabled={busy}
					onClick={onDismiss}
					data-testid="return-ramp-dismiss"
					className="mt-2 inline-flex min-h-10 items-center text-sm font-medium text-teal-2 hover:underline disabled:opacity-50 pointer-coarse:min-h-11"
				>
					Use full {ramp.goalMinutes} min plan
				</button>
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
			</div>
		</details>
	);
}
