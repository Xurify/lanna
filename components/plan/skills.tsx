"use client";

import { useState } from "react";
import Link from "next/link";
import { CapLabel } from "@/components/ui/cap-label";
import { ChoiceMenu } from "@/components/ui/choice-menu";
import { QIcon } from "@/components/quiet/icon";
import { cn } from "@/lib/utils";
import { count, quantity, time, skillSummary, SkillBar } from "./skill-bar";
import { skillNames, PRON_GOOD, skillPercent, type Skill, type SkillWeek } from "@/src/core";

const descriptions = {
	Vocabulary: {
		icon: "words",
		label: "Delayed recall",
		unit: "cards recalled",
		note: "We count your first review of each card each day, at least 24 hours after its previous review. Only exact answers without hints or choices count as recalled.",
		href: "/review",
		action: "Review words",
	},
	Grammar: {
		icon: "grammar",
		label: "Exact first answers",
		unit: "forms correct on the first try",
		note: "Only an exact first answer without help counts. We skip repeats and exercises where you revealed the answer before trying. Accent misses are part of the total.",
		href: "/curriculum",
		action: "Choose a lesson",
	},
	Listening: {
		icon: "listen",
		label: "First-play dictation",
		unit: "dictations exact on the first play",
		note: "Only exact dictations on the first play without help count as correct. The total includes all dictations with playback details. If you replayed and saw the transcript, we count that once, under help.",
		href: "/listen",
		action: "Practice listening",
	},
	Speaking: {
		icon: "speak",
		label: "Pronunciation",
		unit: "lines rated clear",
		note: `Practice time includes all speaking modes. Only scored lines in finished tutor conversations count toward pronunciation. A score of ${PRON_GOOD} or higher counts as clear.`,
		href: "/speak/self-talk",
		action: "Practice solo",
	},
	Reading: {
		icon: "read",
		label: "Independent reading",
		unit: "questions correct without lookups",
		note: "Independent reading means your first read of a story without looking up a word. First reads with lookups and all rereads have separate results.",
		href: "/read",
		action: "Choose a story",
	},
} as const;

function date(day: string) {
	return new Date(day + "T12:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

function results(week: SkillWeek, skill: Skill) {
	const score = week.scores[skill];
	const lines = score.total ? [`${count(score)} ${descriptions[skill].unit}`] : [];
	const e = week.evidence;
	if (!e) return lines;
	if (skill === "Grammar" && e.grammarAccents) {
		lines.push(`${quantity(e.grammarAccents, "answer")} with only accent errors`);
	}
	if (skill === "Listening") {
		const { listeningAssisted, listeningReplayed, listeningMeaning } = e;
		if (listeningAssisted.total) lines.push(`${count(listeningAssisted)} exact with help`);
		if (listeningReplayed.total) lines.push(`${count(listeningReplayed)} exact after replay without help`);
		if (listeningMeaning.total) lines.push(`${count(listeningMeaning)} meanings picked correctly on the first play`);
	}
	if (skill === "Speaking" && e.speakingMinutes) {
		lines.push(`${time(e.speakingMinutes)} of speaking practice`);
		if (!score.total) lines.push("No pronunciation scores");
	}
	if (skill === "Reading") {
		if (e.firstReads) lines.push(quantity(e.firstReads, "independent first read"));
		for (const [group, label] of [
			[e.withLookups, "first read"],
			[e.rereads, "reread"],
		] as const) {
			if (!group.reads) continue;
			const reads = quantity(group.reads, label) + (group === e.withLookups ? " with lookups" : "");
			lines.push(group.total ? `${reads} · ${count(group)} questions correct` : reads);
		}
	}
	return lines;
}

const columns =
	"grid grid-cols-[minmax(0,1.4fr)_1fr_1fr_14px] sm:grid-cols-[180px_1fr_90px_90px_14px] items-center gap-x-1 px-2 sm:gap-x-3 sm:px-3";

export function Skills({ weeks, language }: { weeks: SkillWeek[]; language: string }) {
	const latest = weeks.at(-1)!;
	const lastActive = weeks.findLastIndex((week) => skillNames.some((name) => skillSummary(week, name)));
	const anyResults = lastActive >= 0;
	const [range, setRange] = useState(() =>
		anyResults && weeks[lastActive] !== latest ? weeks.length - 1 - lastActive : 4,
	);
	const prior = weeks.at(-1 - range)!;
	const [skill, setSkill] = useState<Skill>(
		() => skillNames.find((name) => skillSummary(weeks[lastActive] ?? latest, name)) ?? "Vocabulary",
	);
	const info = descriptions[skill];
	const tutor = skill === "Speaking" && latest.tutorHref;
	return (
		<section data-testid="skill-progress" aria-label="Skills">
			<h1 className="text-[28px] font-semibold leading-tight tracking-[-0.025em] sm:text-[34px]">Your {language}</h1>
			{anyResults ? (
				<>
					<div className="mt-1 flex flex-wrap items-center text-sm text-ink-2">
						<CapLabel>Last 7 days compared with</CapLabel>
						<ChoiceMenu
							quiet
							align="end"
							ariaLabel="Compare with"
							value={String(range)}
							options={[
								{ value: "1", label: "1 week ago" },
								{ value: "2", label: "2 weeks ago" },
								{ value: "3", label: "3 weeks ago" },
								{ value: "4", label: "4 weeks ago" },
							]}
							onChange={(value) => setRange(Number(value))}
							className="[&>button]:gap-1 [&>button]:text-sm [&>button]:text-teal-2"
						/>
					</div>
					<div className={cn(columns, "mt-3 text-right text-[13px] text-ink-2")}>
						<span className="text-left">Week ending</span>
						<span className="hidden items-center gap-1.5 text-left sm:flex">
							<span className="size-2 rounded-full bg-teal" />
							Latest <span className="ml-2 h-3 w-0.5 bg-foreground" />
							Earlier
						</span>
						<span>{date(latest.end)}</span>
						<span>{date(prior.end)}</span>
					</div>
				</>
			) : (
				<p className="mt-2 text-sm text-ink-2">
					Choose a skill to see how to get your first result. Lanna shows the last five weeks of practice here.
				</p>
			)}
			<div className="mt-1 space-y-1">
				{skillNames.map((name) => (
					<button
						type="button"
						key={name}
						aria-pressed={skill === name}
						aria-controls="skill-evidence"
						onClick={() => setSkill(name)}
						className={cn(
							columns,
							"w-full rounded-xl py-3 text-left",
							skill === name ? "bg-well text-teal-2" : "hover:bg-well",
						)}
					>
						<span className={anyResults ? "" : "col-span-3 sm:col-span-4"}>
							<span className="flex items-center gap-2 font-semibold max-[370px]:text-sm">
								<QIcon name={descriptions[name].icon} className="max-[370px]:hidden" />
								<CapLabel>{name}</CapLabel>
							</span>
							<span className="ml-[26px] block text-[13px] text-ink-2 max-sm:hidden">{descriptions[name].label}</span>
						</span>
						{anyResults && (
							<SkillBar
								className={cn(
									"hidden h-1.5 sm:block",
									!latest.scores[name].total && !prior.scores[name].total && "invisible",
								)}
								value={skillPercent(latest.scores[name])}
								previous={skillPercent(prior.scores[name])}
							/>
						)}
						{anyResults &&
							[latest, prior].map((week) => (
								<span
									key={week.end}
									className={cn("q-num text-right text-sm", week === latest ? "font-semibold" : "text-ink-2")}
								>
									<span className="sr-only">Week ending {date(week.end)}, </span>
									{skillSummary(week, name) ?? "—"}
								</span>
							))}
						<QIcon name="chev" className={skill === name ? "rotate-90" : ""} />
					</button>
				))}
			</div>
			<div id="skill-evidence" aria-live="polite" className="mt-4 border-t border-line pt-5">
				<h2 className="text-xl font-semibold leading-tight">{info.label}</h2>
				{anyResults && (
					<dl className="mt-3 grid gap-3 text-sm sm:grid-cols-2">
						{[latest, prior].map((week) => {
							const lines = results(week, skill);
							return (
								<div key={week.end}>
									<dt className="mb-1 text-[13px] text-ink-2">
										{date(week.start)} – {date(week.end)}
									</dt>
									{lines.length ? lines.map((line) => <dd key={line}>{line}</dd>) : <dd>No result this week</dd>}
								</div>
							);
						})}
					</dl>
				)}
				{weeks.some((w) => w.scores[skill].total > 0) && (
					<ol aria-label={skill + " by week ending"} className="mt-4 flex max-w-[28rem] gap-2">
						{weeks.map((week) => {
							const result = week.scores[skill],
								value = skillPercent(result);
							return (
								<li key={week.end} className="flex min-w-0 flex-1 flex-col items-center gap-1 text-xs text-ink-2">
									<span className="q-num">{value === null ? "—" : result.right + "/" + result.total}</span>
									<span
										aria-hidden
										className={cn(
											"flex h-12 w-full max-w-11 items-end rounded bg-well",
											value === null && "opacity-40",
										)}
									>
										{value !== null && (
											<span
												className={cn("w-full rounded", week === latest ? "bg-teal" : "bg-ink-3")}
												style={{ height: value + "%" }}
											/>
										)}
									</span>
									<span>{date(week.end)}</span>
								</li>
							);
						})}
					</ol>
				)}
				<p className="mt-3 max-w-[62ch] font-prose text-[15px] leading-snug text-ink-2">{info.note}</p>
				<Link
					href={tutor || info.href}
					className="mt-2 inline-flex min-h-10 items-center gap-1 text-sm font-semibold text-teal-2 hover:underline"
				>
					<CapLabel>{tutor ? "Practice with the tutor" : info.action}</CapLabel>
					<QIcon name="chev" />
				</Link>
			</div>
		</section>
	);
}
