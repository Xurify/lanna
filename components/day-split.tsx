"use client";

import { useState } from "react";
import { MinusIcon, PlusIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { CountryFlag } from "@/components/ui/country-flag";
import { MIN_LANGUAGE_MINUTES, minutesFromShares, sharesFromMinutes, type LanguageDay } from "@/src/core";
import type { PlanStep } from "@/components/day-path";

const MAX_TOTAL = 600;

export function DaySplit({
	day,
	steps,
	onSaved,
	onCancel,
}: {
	day: LanguageDay;
	steps: readonly Pick<PlanStep, "done" | "minutes">[];
	onSaved: (next: LanguageDay) => void;
	onCancel: () => void;
}) {
	const minimum = day.languages.length * MIN_LANGUAGE_MINUTES;
	const multi = day.languages.length > 1;
	const temporary = day.languages.some((l) => l.goalMinutes !== undefined && l.minutes !== l.goalMinutes);
	const [total, setTotal] = useState(day.minutes);
	const [permanent, setPermanent] = useState(false);
	const timeLabel = permanent ? "Minutes a day" : "Time available";
	const [initialShares] = useState(() => sharesFromMinutes(day.languages));
	const [shares, setShares] = useState(initialShares);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const minutes =
		total === day.minutes && shares === initialShares
			? Object.fromEntries(day.languages.map((l) => [l.id, l.minutes]))
			: minutesFromShares(total, shares);
	const sum = Object.values(shares).reduce((n, v) => n + v, 0);
	const pending = steps.filter((step) => !step.done);
	const remaining = pending.reduce((sum, step) => sum + step.minutes, 0);
	const done = steps.length - pending.length;
	const taskCount = `${steps.length} ${steps.length === 1 ? "task" : "tasks"}`;

	const save = async (scope: "today" | "daily" | "reset") => {
		setBusy(true);
		setError(null);
		const res = await fetch(`/api/day?tz=${new Date().getTimezoneOffset()}`, {
			method: "PUT",
			headers: { "content-type": "application/json" },
			body: JSON.stringify({ minutes, scope }),
		}).catch(() => null);
		if (!res?.ok) {
			setError("Could not save the split. Check that Lanna is still running.");
			setBusy(false);
			return;
		}
		onSaved((await res.json()) as LanguageDay);
	};

	return (
		<div className="mb-4 rounded-[12px] bg-well p-4" data-testid="day-split">
			{pending.length > 0 && (
				<div
					className="q-num mb-3 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 border-b border-border pb-3 text-sm"
					data-testid="plan-summary"
				>
					<span className="font-medium">Current plan</span>
					<span className="text-ink-2">
						{done ? `${done} of ${taskCount} done` : taskCount} · about {remaining} min{done > 0 && " left"}
					</span>
				</div>
			)}
			<div className="flex flex-wrap items-center justify-between gap-3">
				<p className="text-[14px] font-[550] text-foreground">{timeLabel}</p>
				<Stepper
					value={total}
					onChange={setTotal}
					min={minimum}
					max={Math.max(day.minutes, MAX_TOTAL)}
					step={5}
					unit="min"
					label={timeLabel}
					testid="day-split-total"
				/>
			</div>
			{multi && (
				<ul className="mt-3 flex flex-col divide-y divide-[var(--q-line)]" aria-label="Each language's share">
					{day.languages.map((l) => (
						<li
							key={l.id}
							className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-2 py-2.5 @md:grid-cols-[auto_minmax(0,1fr)_auto_auto] @md:gap-x-3"
							data-testid={`day-split-${l.id}`}
						>
							<span className="row-span-2 @md:row-span-1">
								<CountryFlag lang={l.id} />
							</span>
							<span className="min-w-0 text-[14px] text-foreground [overflow-wrap:anywhere]">
								{l.endonym !== l.english && <span className="hidden @md:inline">{l.endonym} </span>}
								<span className="@md:text-ink-3">{l.english}</span>
							</span>
							<Stepper
								value={shares[l.id] ?? 0}
								onChange={(v) => setShares((s) => ({ ...s, [l.id]: v }))}
								min={5}
								max={100}
								step={5}
								unit="%"
								label={`${l.english}'s share`}
								testid={`day-split-share-${l.id}`}
							/>
							<span
								className="q-num col-start-2 row-start-2 text-[13px] text-ink-2 @md:col-start-4 @md:row-start-1 @md:w-16 @md:text-right"
								data-testid={`day-split-minutes-${l.id}`}
							>
								{minutes[l.id]} min
							</span>
						</li>
					))}
				</ul>
			)}
			<div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
				<button
					type="button"
					className="q-btn ghost text-teal-2"
					disabled={busy || total === minimum}
					onClick={() => {
						setTotal(minimum);
						setPermanent(false);
					}}
				>
					Quick session · {minimum} min
				</button>
				{temporary && (
					<button type="button" className="q-btn ghost" disabled={busy} onClick={() => void save("reset")}>
						Restore usual plan
					</button>
				)}
			</div>
			{multi && (
				<p className="mt-2 text-sm text-ink-3" aria-live="polite">
					Total {total} min · At least 5 min per language.{sum !== 100 ? " Shares are scaled to fit." : ""}
				</p>
			)}
			<label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm">
				<input
					type="checkbox"
					className="size-4 accent-teal"
					checked={permanent}
					onChange={(e) => setPermanent(e.target.checked)}
				/>
				Also change my daily {multi ? "goals" : "goal"}
			</label>
			{error && (
				<p className="mt-2 text-[13px] text-[var(--q-miss)]" role="alert">
					{error}
				</p>
			)}
			<div className="mt-3 flex justify-end gap-2">
				<button type="button" className="q-btn sec" onClick={onCancel}>
					Cancel
				</button>
				<button
					type="button"
					className="q-btn primary"
					onClick={() => void save(permanent ? "daily" : "today")}
					disabled={busy}
					data-testid="day-split-save"
				>
					{permanent ? (multi ? "Save daily goals" : "Save daily goal") : "Apply for today"}
				</button>
			</div>
		</div>
	);
}

function Stepper({
	value,
	onChange,
	min,
	max,
	step,
	unit,
	label,
	testid,
}: {
	value: number;
	onChange: (v: number) => void;
	min: number;
	max: number;
	step: number;
	unit: string;
	label: string;
	testid?: string;
}) {
	const set = (v: number) => onChange(Math.max(min, Math.min(max, v)));
	const btn =
		"grid size-9 place-items-center text-ink-3 transition-colors hover:text-foreground disabled:opacity-40 disabled:hover:text-ink-3 pointer-coarse:size-11";
	return (
		<div
			role="group"
			aria-label={label}
			className="row-span-2 flex items-center rounded-[9px] bg-card @md:row-span-1 ring-1 ring-[var(--q-line-2)]"
			data-testid={testid}
		>
			<button
				type="button"
				aria-label={`Less, ${label}`}
				className={cn(btn, "rounded-l-[9px]")}
				disabled={value <= min}
				onClick={() => set(value - step)}
			>
				<MinusIcon className="size-4" />
			</button>
			<span
				className="q-num min-w-12 text-center @md:min-w-[64px] text-[14px] font-[550] text-foreground"
				aria-live="polite"
			>
				{value}
				{unit === "%" ? "%" : ` ${unit}`}
			</span>
			<button
				type="button"
				aria-label={`More, ${label}`}
				className={cn(btn, "rounded-r-[9px]")}
				disabled={value >= max}
				onClick={() => set(value + step)}
			>
				<PlusIcon className="size-4" />
			</button>
		</div>
	);
}
