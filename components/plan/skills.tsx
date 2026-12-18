"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { CapLabel } from "@/components/ui/cap-label";
import { ChoiceMenu } from "@/components/ui/choice-menu";
import { QIcon } from "@/components/quiet/icon";
import { cn } from "@/lib/utils";
import { count, quantity, time, skillSummary, SkillBar } from "./skill-bar";
import { skillNames, PRON_GOOD, skillPercent, type Skill, type SkillScore, type SkillWeek } from "@/src/core";

const descriptions = {
	Vocabulary: {
		icon: "words",
		label: "Delayed recall",
		measure: "Cards recalled",
		note: "We check each card once a day, at least 24 hours after its last review. Recall means an exact first try without hints or choices.",
		href: "/review",
		action: "Review words",
	},
	Grammar: {
		icon: "grammar",
		label: "Exact first answers",
		measure: "Correct forms",
		note: "First answers must be exact, including accents, without help. We skip repeats and answers revealed before you tried.",
		href: "/curriculum",
		action: "Choose a lesson",
	},
	Listening: {
		icon: "listen",
		label: "First-play dictation",
		measure: "Exact on first play",
		note: "All tracked dictations count toward the total. Only exact first plays without help count as correct. Replays with help appear under help.",
		href: "/listen",
		action: "Practice listening",
	},
	Speaking: {
		icon: "speak",
		label: "Pronunciation",
		measure: "Clear lines",
		note: `All speaking practice counts toward your time. We score only finished tutor conversations. Lines rated ${PRON_GOOD} or higher count as clear.`,
		href: "/speak/self-talk",
		action: "Practice solo",
	},
	Reading: {
		icon: "read",
		label: "Independent reading",
		measure: "Without lookups",
		note: "Only questions from your first read without word lookups count toward your score.",
		href: "/read",
		action: "Choose a story",
	},
} as const;

function date(day: string) {
	return new Date(day + "T12:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

function weekDates({ start, end }: SkillWeek) {
	const last = start.slice(0, 7) === end.slice(0, 7) ? Number(end.slice(-2)) : date(end);
	return `${date(start)}–${last}`;
}

function result(score?: SkillScore) {
	return score?.total ? count(score) : null;
}

function readingResult(score?: SkillScore & { reads?: number }, reads = score?.reads) {
	if (!reads) return result(score);
	return (
		<>
			{score?.total ? count(score) + " " : null}
			<span className="block text-xs font-normal text-ink-2">{quantity(reads, "read")}</span>
		</>
	);
}

function SkillResults({ skill, weeks }: { skill: Skill; weeks: SkillWeek[] }) {
	const main = weeks.map(({ scores, evidence }) => {
		if (skill === "Reading") return readingResult(scores.Reading, evidence?.firstReads);
		if (skill === "Speaking" && !scores.Speaking.total && evidence?.speakingMinutes) return "Unscored";
		return result(scores[skill]);
	});
	const rows: { label: string; values: ReactNode[] }[] = [{ label: descriptions[skill].measure, values: main }];
	function row(label: string, value: (week: SkillWeek) => ReactNode) {
		const values = weeks.map(value);
		if (values.some((v) => v != null)) rows.push({ label, values });
	}
	if (skill === "Grammar" && weeks.some((week) => week.evidence?.grammarAccents)) {
		row("Accent-only misses", (week) => (week.scores.Grammar.total ? week.evidence?.grammarAccents : null));
	}
	if (skill === "Listening") {
		row("Exact after replay", (week) => result(week.evidence?.listeningReplayed));
		row("Exact with help", (week) => result(week.evidence?.listeningAssisted));
		row("Meaning on first play", (week) => result(week.evidence?.listeningMeaning));
	}
	if (skill === "Speaking") {
		row("Practice time", ({ evidence }) => (evidence?.speakingMinutes ? time(evidence.speakingMinutes) : null));
	}
	if (skill === "Reading") {
		row("With lookups", ({ evidence }) => readingResult(evidence?.withLookups));
		row("Rereads", ({ evidence }) => readingResult(evidence?.rereads));
	}
	return (
		<table className="w-full text-end text-sm">
			<thead className="text-[13px] text-ink-2">
				<tr>
					<th scope="col" className="pb-1 text-start font-normal">
						{skill === "Reading" ? "Questions right" : "Result"}
					</th>
					{weeks.map((week) => (
						<th key={week.end} scope="col" className="q-num w-[29%] pb-1 ps-2 text-end font-normal whitespace-nowrap">
							{weekDates(week)}
						</th>
					))}
				</tr>
			</thead>
			<tbody>
				{rows.map(({ label, values }, index) => (
					<tr key={label} className={cn("align-baseline", index === 0 ? "font-medium" : "text-ink-2")}>
						<th scope="row" className="py-0.5 text-start font-medium">
							{label}
						</th>
						{values.map((value, i) => (
							<td
								className="q-num py-0.5 ps-2"
								key={weeks[i]!.end}
								aria-label={value == null ? "No result this week" : undefined}
							>
								<bdi>{value ?? "—"}</bdi>
							</td>
						))}
					</tr>
				))}
			</tbody>
		</table>
	);
}

function SkillHistory({
	weeks,
	skill,
	prior,
	onCompare,
}: {
	weeks: SkillWeek[];
	skill: Skill;
	prior: SkillWeek;
	onCompare: (range: number) => void;
}) {
	return (
		<ol aria-label={skill + " by week ending"} className="grid grid-cols-5 gap-1 self-center">
			{weeks.map((week, index) => {
				const score = week.scores[skill];
				const rate = skillPercent(score);
				const latest = index === weeks.length - 1;
				const selected = week === prior;
				const label = `${weekDates(week)}, ${rate === null ? "no score" : count(score) + ", " + rate + "%"}`;
				const bar = (
					<>
						<span className={cn("q-num text-[13px] font-semibold", latest && "text-teal-2")}>
							{rate === null ? "—" : rate + "%"}
						</span>
						<span aria-hidden className="flex h-[72px] w-3/5 max-w-10 items-end rounded bg-well">
							{rate !== null && (
								<span
									className={cn(
										"w-full rounded motion-safe:transition-[height,background-color] motion-safe:duration-200",
										latest ? "bg-teal" : selected ? "bg-foreground" : "bg-ink-3",
									)}
									style={{ height: rate + "%" }}
								/>
							)}
						</span>
						<span className={cn("text-xs text-ink-2", selected && "font-semibold underline underline-offset-4")}>
							{date(week.end)}
						</span>
					</>
				);
				const column = "flex w-full flex-col items-center gap-1.5 rounded-md py-1.5";
				return (
					<li key={week.end}>
						{latest ? (
							<span className={column} title={label}>
								<span className="sr-only">Latest week, {rate === null ? "no score" : count(score)}. </span>
								{bar}
							</span>
						) : (
							<button
								type="button"
								aria-label={"Compare with " + label}
								aria-pressed={selected}
								title={"Compare with " + label}
								className={cn(column, "hover:bg-well focus-visible:ring-2 focus-visible:ring-teal")}
								onClick={() => onCompare(weeks.length - 1 - index)}
							>
								{bar}
							</button>
						)}
					</li>
				);
			})}
		</ol>
	);
}

const columns =
	"grid grid-cols-[minmax(0,1.45fr)_1fr_1fr_16px] @xl:grid-cols-[180px_minmax(0,1fr)_100px_100px_16px] items-center gap-x-1 px-2 @xl:gap-x-3 @xl:px-3";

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
	const hasScores = weeks.some((week) => week.scores[skill].total);
	const comparison = [latest, prior];
	const showComparison = hasScores || comparison.some((week) => skillSummary(week, skill));
	const note = <p className="max-w-[60ch] font-prose text-[15px] leading-snug text-ink-2">{info.note}</p>;
	return (
		<section data-testid="skill-progress" aria-label="Skills" className="@container">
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
					<div className={cn(columns, "mt-3 text-end text-[13px] text-ink-2")}>
						<span className="text-start @xl:hidden">Week ending</span>
						<span className="hidden text-start @xl:block">Skill</span>
						<span className="hidden text-start @xl:block">Accuracy</span>
						{comparison.map((week) => (
							<span key={week.end} className="flex items-center justify-end gap-1.5">
								<span
									className={cn(
										"hidden shrink-0 @xl:block",
										week === latest ? "size-2 rounded-full bg-teal" : "h-3 w-0.5 bg-foreground",
									)}
								/>
								<span className="hidden @xl:block">{weekDates(week)}</span>
								<span className="@xl:hidden">{date(week.end)}</span>
							</span>
						))}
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
							"w-full rounded-xl py-3 text-start",
							skill === name ? "bg-well text-teal-2" : "hover:bg-well",
						)}
					>
						<span className={anyResults ? "" : "col-span-3 @xl:col-span-4"}>
							<span className="flex items-center gap-2 font-semibold @max-[336px]:text-sm">
								<QIcon name={descriptions[name].icon} className="@max-[336px]:hidden" />
								<CapLabel>{name}</CapLabel>
							</span>
							<span className="ms-6 hidden text-[13px] text-ink-2 @xl:block">{descriptions[name].label}</span>
						</span>
						{anyResults && (
							<SkillBar
								className={cn(
									"hidden h-1.5 @xl:block",
									!latest.scores[name].total && !prior.scores[name].total && "invisible",
								)}
								value={skillPercent(latest.scores[name])}
								previous={skillPercent(prior.scores[name])}
							/>
						)}
						{anyResults &&
							comparison.map((week) => (
								<span
									key={week.end}
									className={cn("q-num text-end text-sm", week === latest ? "font-semibold" : "text-ink-2")}
								>
									<span className="sr-only">Week ending {date(week.end)}, </span>
									<bdi>{skillSummary(week, name) ?? "—"}</bdi>
								</span>
							))}
						<QIcon name="chev" className={skill === name ? "rotate-90" : "rtl:rotate-180"} />
					</button>
				))}
			</div>
			<div id="skill-evidence" className="mt-4 border-t border-border pt-3">
				<div className="flex flex-wrap items-center justify-between gap-x-2">
					<h2 className="text-xl font-semibold leading-tight @max-[336px]:text-[17px]">{info.label}</h2>
					<Link
						href={tutor || info.href}
						className="inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-teal-2 hover:underline @max-[336px]:text-[13px]"
					>
						<CapLabel>{tutor ? "Practice with the tutor" : info.action}</CapLabel>
						<QIcon name="chev" className="rtl:rotate-180 @max-[336px]:hidden" />
					</Link>
				</div>
				<div className={cn("mt-2 grid gap-4", showComparison && "@[40rem]:grid-cols-2 @[40rem]:gap-8")}>
					<div className="space-y-3" aria-live="polite" aria-atomic="true">
						<span className="sr-only">{info.label}</span>
						{showComparison && <SkillResults skill={skill} weeks={comparison} />}
						{(hasScores || !showComparison) && note}
					</div>
					{hasScores ? (
						<SkillHistory weeks={weeks} skill={skill} prior={prior} onCompare={setRange} />
					) : (
						showComparison && note
					)}
				</div>
			</div>
		</section>
	);
}
