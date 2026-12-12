"use client";

import { useState } from "react";
import Link from "next/link";
import { CapLabel } from "@/components/ui/cap-label";
import { QIcon } from "@/components/quiet/icon";
import { cn } from "@/lib/utils";
import {
	skillPercent as percent,
	skillNames,
	PRON_GOOD,
	type Skill,
	type SkillWeek,
	type SkillScore,
} from "@/src/core";

const descriptions = {
	Vocabulary: {
		icon: "words",
		label: "Delayed recall",
		unit: "cards recalled",
		note: "First review of each card that day, at least 24 hours since the last review. Only exact answers without hints or choices count as correct.",
		href: "/review",
		action: "Review words",
	},
	Grammar: {
		icon: "grammar",
		label: "First answers",
		unit: "forms correct",
		note: "Exact first answers without help in grammar lessons. Repeated attempts and exercises where you revealed the answer first are left out.",
		href: "/curriculum",
		action: "Choose a lesson",
	},
	Listening: {
		icon: "listen",
		label: "First play",
		unit: "meanings caught",
		note: "A correct answer counts when you pick the meaning on the first play without seeing the transcript. Dictation and older attempts without playback details are left out.",
		href: "/listen",
		action: "Practice listening",
	},
	Speaking: {
		icon: "speak",
		label: "Pronunciation",
		unit: "lines rated clear",
		note:
			"Only scored lines in completed Speak conversations count. A pronunciation score of " +
			PRON_GOOD +
			" or higher counts as clear. This measures pronunciation alone.",
		href: "/speak",
		action: "Practice speaking",
	},
	Reading: {
		icon: "read",
		label: "Without lookups",
		unit: "questions correct",
		note: "Questions from your first reading of each story. Stories where you tapped a word for help are left out.",
		href: "/read",
		action: "Choose a story",
	},
} as const;

function date(day: string) {
	return new Date(day + "T12:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric" });
}
function count(s: SkillScore) {
	return s.total ? s.right + " of " + s.total : "No attempts";
}

export function Skills({ weeks, language }: { weeks: SkillWeek[]; language: string }) {
	const [range, setRange] = useState(4);
	const latest = weeks.at(-1)!;
	const [skill, setSkill] = useState<Skill>(
		() => skillNames.find((name) => latest.scores[name].total > 0) ?? "Vocabulary",
	);
	const prior = weeks.at(-1 - range)!;
	const anyResults = weeks.some((week) => skillNames.some((name) => week.scores[name].total > 0));
	const info = descriptions[skill],
		current = latest.scores[skill],
		before = prior.scores[skill];
	return (
		<section className="mt-5" data-testid="skill-progress" aria-label="Skills">
			<div className="flex flex-wrap items-center justify-between gap-2">
				<h1 className="text-[28px] font-semibold leading-tight tracking-[-0.025em] sm:text-[34px]">Your {language}</h1>
				{anyResults && (
					<div className="q-segc" role="group" aria-label="Compare with">
						{[1, 4].map((n) => (
							<button
								key={n}
								type="button"
								onClick={() => setRange(n)}
								className={range === n ? "on" : ""}
								aria-pressed={range === n}
							>
								{n === 1 ? "1 week" : "4 weeks"}
							</button>
						))}
					</div>
				)}
			</div>
			{anyResults ? (
				<>
					<p className="mt-2 text-sm text-ink-2">
						Last 7 days compared with {range === 1 ? "one week" : "four weeks"} ago
					</p>
					<div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-1 text-[13px] text-ink-2">
						<span className="flex items-center gap-2">
							<span className="size-2.5 rounded-full bg-teal" />
							{date(latest.start)} – {date(latest.end)}
						</span>
						<span className="flex items-center gap-2">
							<span className="h-3 w-0.5 bg-foreground" />
							{date(prior.start)} – {date(prior.end)}
						</span>
					</div>
				</>
			) : (
				<p className="mt-2 text-sm text-ink-2">
					Choose a skill to see how to get your first result. Lanna shows the last five weeks of practice here.
				</p>
			)}
			<div className="mt-3 space-y-1">
				{skillNames.map((name) => {
					const item = descriptions[name],
						score = latest.scores[name],
						previous = prior.scores[name],
						value = percent(score),
						old = percent(previous);
					const delta = value !== null && old !== null ? value - old : null;
					return (
						<button
							type="button"
							key={name}
							aria-pressed={skill === name}
							aria-controls="skill-evidence"
							onClick={() => setSkill(name)}
							className={cn(
								"grid w-full grid-cols-[minmax(0,1fr)_auto_54px_15px] items-center gap-x-2 gap-y-2 rounded-xl px-3 py-3 text-left sm:grid-cols-[162px_1fr_60px_64px_18px] sm:gap-3",
								skill === name ? "bg-well text-teal-2" : "hover:bg-well",
							)}
						>
							<span>
								<span className="flex items-center gap-2 font-semibold max-[370px]:text-sm">
									<QIcon name={item.icon} />
									<CapLabel>{name}</CapLabel>
								</span>
								<span className="ml-[26px] block text-[13px] text-ink-2 max-sm:hidden">{item.label}</span>
							</span>
							<span
								aria-hidden
								className={cn(
									value === null && old === null && "invisible max-sm:hidden",
									"relative col-span-full row-start-2 h-2.5 rounded-full bg-[var(--q-line-2)] sm:col-span-1 sm:col-start-2 sm:row-start-1",
								)}
							>
								{value !== null && (
									<span
										className="block h-full rounded-full bg-teal motion-safe:transition-[width]"
										style={{ width: value + "%" }}
									/>
								)}
								{old !== null && (
									<span
										className="absolute -top-1 h-[18px] w-0.5 -translate-x-1/2 bg-foreground outline-1 outline-background motion-safe:transition-[left]"
										style={{ left: old + "%" }}
									/>
								)}
							</span>
							<span className="q-num text-right font-semibold">
								{value === null ? <span className="text-[13px] font-normal text-ink-2">No data</span> : value + "%"}
							</span>
							<span className="q-num text-right text-[13px] text-ink-2">
								{delta === null ? "—" : (delta > 0 ? "+" : "") + delta + " pts"}
							</span>
							<QIcon name="chev" className={skill === name ? "rotate-90" : ""} />
							<span className="sr-only">
								{count(score)} in the last 7 days, {count(previous)} earlier
							</span>
						</button>
					);
				})}
			</div>
			<div
				id="skill-evidence"
				aria-live="polite"
				className="mt-4 grid gap-4 border-t border-line pt-5 sm:grid-cols-[1fr_232px]"
			>
				<div>
					<h2 className="text-xl font-semibold leading-tight">
						{current.total ? count(current) + " " + info.unit : skill + " · " + info.label}
					</h2>
					<p className="mt-1 text-sm text-ink-2">
						{current.total ? "Last 7 days" : "No qualifying attempts in the last 7 days"} ·{" "}
						{before.total ? count(before) + " earlier" : "No earlier result"}
					</p>
					<p className="mt-2 max-w-[54ch] font-prose text-[15px] leading-snug text-ink-2">{info.note}</p>
					<Link
						href={info.href}
						className="mt-2 inline-flex min-h-10 items-center gap-1 text-sm font-semibold text-teal-2 hover:underline"
					>
						<CapLabel>{info.action}</CapLabel>
						<QIcon name="chev" />
					</Link>
				</div>
				{weeks.slice(-range - 1).some((w) => w.scores[skill].total > 0) && (
					<ol className="flex items-end gap-2 self-center" aria-label={skill + " results by week ending"}>
						{weeks.slice(-range - 1).map((w) => {
							const result = w.scores[skill],
								pct = percent(result);
							return (
								<li
									key={w.end}
									className="flex flex-1 flex-col items-center gap-1 text-xs text-ink-2"
									title={count(result)}
								>
									<span className="sr-only">
										Week ending {date(w.end)}, {count(result)}
									</span>
									<span aria-hidden>{pct === null ? "—" : pct + "%"}</span>
									<span aria-hidden className="flex h-16 w-full max-w-10 items-end rounded-sm bg-well">
										{pct !== null && (
											<span
												className={cn("w-full rounded-sm", w === latest ? "bg-teal" : "bg-ink-3")}
												style={{ height: pct + "%" }}
											/>
										)}
									</span>
									<span aria-hidden className="whitespace-nowrap">
										{date(w.end)}
									</span>
								</li>
							);
						})}
					</ol>
				)}
			</div>
			{anyResults && (
				<p className="mt-1 text-[13px] leading-relaxed text-ink-2">
					Results reflect the tasks you tried. Difficulty and sample size can change each week. Changes are in
					percentage points.
				</p>
			)}
		</section>
	);
}
