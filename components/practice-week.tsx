"use client";

import { useState } from "react";
import Link from "next/link";
import { cn } from "@/lib/utils";
import type { PracticeDay } from "@/src/core";

const measures = [
	{ id: "recalled", title: "Recall" },
	{ id: "lessons", title: "Lessons" },
	{ id: "minutes", title: "Minutes" },
] as const;

type Measure = (typeof measures)[number]["id"];

function sum(days: PracticeDay[], key: Measure | "attempts" | "recovered") {
	return Math.round(days.reduce((total, day) => total + day[key], 0));
}

function count(days: PracticeDay[], metric: Measure) {
	const n = sum(days, metric);
	if (metric === "recalled") return `${n} of ${sum(days, "attempts")}`;
	if (metric === "minutes") return `${n} min`;
	return `${n} lesson${n === 1 ? "" : "s"}`;
}

function date(day: PracticeDay, weekday = false) {
	const d = new Date(day.day + "T12:00:00");
	return d.toLocaleDateString("en-US", weekday ? { weekday: "short" } : { month: "short", day: "numeric" });
}

export function PracticeWeek({ history, overview = false }: { history: PracticeDay[]; overview?: boolean }) {
	const week = history.slice(-7);
	const previous = history.slice(-14, -7);
	const [choice, setChoice] = useState<Measure | null>(null);
	const [selected, setSelected] = useState<number | null>(null);
	const metric = choice ?? (sum(week, "attempts") ? "recalled" : "minutes");
	const recall = metric === "recalled";
	const current = selected === null ? week : week.slice(selected, selected + 1);
	const earlier = selected === null ? previous : previous.slice(selected, selected + 1);
	const recovered = sum(current, "recovered");
	const examples = [...new Set(current.flatMap((day) => day.examples))].slice(-3);
	const attempts = sum(current, "attempts");
	const ceiling = Math.max(1, ...week.map((day) => (recall ? day.attempts : day[metric])));
	const height = (value: number) => (value > 0 ? Math.min(100, Math.max(4, (value / ceiling) * 100)) + "%" : "2px");
	return (
		<section className="mt-6" aria-label="Practice over the last seven days" data-testid="practice-week">
			<h2 className="q-sh">
				Last 7 days
				{overview && (
					<Link href="/progress" className="order-3 py-2 -my-2 text-teal-2 hover:underline">
						View progress
					</Link>
				)}
			</h2>
			<div className="q-card px-4 pt-4 pb-3.5 sm:px-5">
				<div className="flex flex-wrap items-center justify-between gap-3">
					<div aria-live="polite" aria-atomic="true">
						<p className="q-num text-[23px] font-semibold leading-tight tracking-[-0.02em]">
							{recall && !attempts ? "Waiting for a spaced review" : count(current, metric)}
							{recall && attempts > 0 ? " recalled" : ""}
						</p>
						<p className="mt-0.5 text-[13px] text-ink-3">
							{selected === null ? `${date(week[0]!)} – ${date(week[6]!)}` : date(week[selected]!)}
							{sum(earlier, recall ? "attempts" : metric) > 0 && (
								<>
									{" "}
									· {count(earlier, metric)} {selected === null ? "the week before" : "a week earlier"}
								</>
							)}
						</p>
					</div>
					<div role="group" aria-label="Measure" className="flex rounded-[10px] bg-well p-1 max-sm:w-full">
						{measures.map(({ id, title }) => (
							<button
								type="button"
								key={id}
								aria-pressed={metric === id}
								onClick={() => {
									setChoice(id);
									setSelected(null);
								}}
								className="lanna-press min-h-8 flex-1 rounded-[7px] px-3 text-[13px] font-[550] text-ink-3 hover:text-foreground aria-pressed:bg-teal-wash aria-pressed:text-teal-2 pointer-coarse:min-h-11"
							>
								{title}
							</button>
						))}
					</div>
				</div>
				<div
					className="mt-4 grid grid-cols-7 gap-1"
					role="group"
					aria-label="Select a day or press again for the whole week"
				>
					{week.map((day, index) => {
						const value = Math.round(day[metric]);
						const active = selected === index;
						const today = index === week.length - 1;
						return (
							<button
								type="button"
								key={day.day}
								aria-pressed={active}
								aria-label={`${date(day)}, ${count([day], metric)}${recall ? " recalled" : ""}`}
								onClick={() => setSelected(active ? null : index)}
								className="flex flex-col items-center gap-1 rounded-lg pb-1.5 pt-1 text-[12px] hover:bg-well aria-pressed:bg-well"
							>
								<span className="q-num font-[550] text-ink-2">{recall && day.attempts === 0 ? "–" : value}</span>
								<span className="relative flex h-[76px] w-full max-w-8 items-end justify-center" aria-hidden="true">
									{recall && day.attempts > 0 && (
										<span
											className="absolute bottom-0 w-full rounded-[5px] bg-teal-line"
											style={{ height: height(day.attempts) }}
										/>
									)}
									<span
										className={cn("relative w-full rounded-[5px]", value ? "bg-teal" : "bg-well-2")}
										style={{ height: height(value) }}
									/>
								</span>
								<span className={cn("mt-1", today || active ? "font-semibold text-teal-2" : "text-ink-3")}>
									{today ? "Today" : date(day, true)}
								</span>
							</button>
						);
					})}
				</div>
				<div className="mt-2 border-t pt-3 text-[13px] leading-5 text-ink-2">
					{recall ? (
						<>
							{recovered > 0 && (
								<p className="mb-1 font-semibold text-teal-2 [overflow-wrap:anywhere]">
									{recovered} correct {recovered === 1 ? "answer" : "answers"} after earlier misses
									{examples.length ? <> · {examples.join(" · ")}</> : "."}
								</p>
							)}
							{attempts ? (
								<p>
									Only first tries after a gap of 24 hours or more count. The solid part shows exact answers typed
									without help.
								</p>
							) : (
								<p>
									Review a card at least 24 hours after you last saw it. Only your first try counts.{" "}
									<Link className="text-teal-2 underline underline-offset-2" href="/review">
										Open Review
									</Link>
								</p>
							)}
						</>
					) : metric === "minutes" ? (
						<p>
							{selected === null
								? `You logged time on ${week.filter((day) => day.minutes > 0).length} of 7 days.`
								: `${count(current, "lessons")} finished.`}{" "}
							{sum(current, "attempts")
								? `You recalled ${count(current, "recalled")} without help.`
								: "Come back after a day to see what you can recall."}
						</p>
					) : (
						<p>
							{sum(current, "lessons")
								? "Each finished lesson counts, including repeat practice."
								: "Finish a lesson to record it here."}{" "}
							<Link className="text-teal-2 underline underline-offset-2" href="/curriculum">
								See your units
							</Link>
						</p>
					)}
					{selected !== null && (
						<button
							type="button"
							className="mt-1 min-h-11 py-1 text-teal-2 underline underline-offset-2"
							onClick={() => setSelected(null)}
						>
							Show whole week
						</button>
					)}
				</div>
			</div>
		</section>
	);
}
