"use client";

/**
 * The log page: a day switcher over the days that have something in them,
 * and the selected day (components/log/day-log-view.tsx). Past days are read
 * only and read the same way as today.
 */

import { useEffect, useMemo, useRef, useState } from "react";
import { TodayLink } from "@/components/today-link";
import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { SidebarToggle } from "@/components/sidebar";
import { DayLogView } from "@/components/log/day-log-view";
import type { DayLog } from "@/src/core";
import { useActiveLanguage } from "@/components/speech";

const WEEKDAY = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTH = [
	"January",
	"February",
	"March",
	"April",
	"May",
	"June",
	"July",
	"August",
	"September",
	"October",
	"November",
	"December",
];

/** "Monday, November 2" for a YYYY-MM-DD key. */
function dayTitle(day: string): string {
	const d = new Date(`${day}T12:00:00`);
	return `${WEEKDAY[d.getDay()]}, ${MONTH[d.getMonth()]} ${d.getDate()}`;
}

function shortDay(day: string): string {
	const d = new Date(`${day}T12:00:00`);
	return `${WEEKDAY[d.getDay()]!.slice(0, 3)} ${d.getDate()}`;
}

export function LogPage({ initial = null }: { initial?: { today: string; days: DayLog[] } | null }) {
	const lang = useActiveLanguage();
	const [days, setDays] = useState<DayLog[] | null>(initial?.days ?? null);
	const [today, setToday] = useState(initial?.today ?? "");
	const [failed, setFailed] = useState(false);
	const [selectedDay, setSelectedDay] = useState<string | null>(() => {
		if (!initial?.days.length) return null;
		const sorted = [...initial.days].sort((left, right) => left.day.localeCompare(right.day));
		return sorted.find((entry) => entry.day === initial.today)?.day ?? sorted[sorted.length - 1]?.day ?? null;
	});
	const hasPickedRef = useRef(false);
	const activeTabRef = useRef<HTMLButtonElement | null>(null);

	useEffect(() => {
		void fetch(`/api/daylog?list=60&tz=${new Date().getTimezoneOffset()}`)
			.then((response) => {
				if (!response.ok) throw new Error(String(response.status));
				return response.json() as Promise<{ today: string; days: DayLog[] }>;
			})
			.then((payload) => {
				setToday(payload.today);
				setDays(payload.days);
				if (!hasPickedRef.current) {
					const sorted = [...payload.days].sort((left, right) => left.day.localeCompare(right.day));
					setSelectedDay(
						sorted.find((entry) => entry.day === payload.today)?.day ?? sorted[sorted.length - 1]?.day ?? null,
					);
				}
			})
			.catch(() => setFailed(true));
	}, []);

	const list = useMemo(() => (days ? [...days].sort((left, right) => left.day.localeCompare(right.day)) : []), [days]);
	const activeIndex =
		list.length === 0
			? -1
			: (() => {
					const found = list.findIndex((entry) => entry.day === selectedDay);
					return found >= 0 ? found : list.length - 1;
				})();
	const log = activeIndex >= 0 ? (list[activeIndex] ?? null) : null;
	const isToday = log?.day === today;

	useEffect(() => {
		activeTabRef.current?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
	}, [activeIndex, list.length]);
	return (
		<div className="relative min-h-dvh bg-background" data-testid="log-page">
			<div className="lanna-drag absolute inset-x-0 top-0 h-13" aria-hidden="true" />
			<header className="sticky top-0 z-10 flex items-center gap-2 bg-background px-3 py-2">
				<SidebarToggle />
			</header>
			<main className="mx-auto w-full max-w-3xl px-5 pb-20">
				<TodayLink />
				<h1 className="mt-3 text-[34px] font-semibold leading-[1.15] tracking-[-0.028em]">Log</h1>
				<p className="q-line dim mt-1">What you did each day, from your own records.</p>

				<div className="mt-6 flex items-center gap-2" data-testid="log-switcher">
					<button
						type="button"
						className="q-btn sec !px-2.5"
						onClick={() => {
							const previous = list[activeIndex - 1];
							if (!previous) return;
							hasPickedRef.current = true;
							setSelectedDay(previous.day);
						}}
						disabled={activeIndex <= 0}
						aria-label="Earlier day"
					>
						<ChevronLeftIcon className="size-4" strokeWidth={1.6} />
						<span className="max-sm:hidden">Earlier</span>
					</button>
					<div className="flex min-w-0 flex-1 gap-1.5 overflow-x-auto py-1" role="tablist" aria-label="Days">
						{list.map((entry, index) => (
							<button
								key={entry.day}
								ref={index === activeIndex ? activeTabRef : undefined}
								type="button"
								role="tab"
								aria-selected={index === activeIndex}
								onClick={() => {
									hasPickedRef.current = true;
									setSelectedDay(entry.day);
								}}
								className={cn(
									"q-num h-8 shrink-0 rounded-md px-3 text-[13px]",
									index === activeIndex
										? "bg-teal-wash font-[600] text-teal-2"
										: "text-ink-3 hover:bg-well hover:text-ink-2",
								)}
							>
								{entry.day === today ? "Today" : shortDay(entry.day)}
							</button>
						))}
					</div>
					<button
						type="button"
						className="q-btn sec !px-2.5"
						onClick={() => {
							const next = list[activeIndex + 1];
							if (!next) return;
							hasPickedRef.current = true;
							setSelectedDay(next.day);
						}}
						disabled={activeIndex < 0 || activeIndex >= list.length - 1}
						aria-label="Later day"
					>
						<span className="max-sm:hidden">Later</span>
						<ChevronRightIcon className="size-4" strokeWidth={1.6} />
					</button>
				</div>

				{log ? (
					<section className="mt-6" aria-label={dayTitle(log.day)}>
						<h2 className="text-[22px] font-semibold tracking-[-0.022em]" lang={lang?.code}>
							{dayTitle(log.day)}
						</h2>
						<div className="mt-4">
							<DayLogView log={log} isToday={isToday} />
						</div>
					</section>
				) : (
					<p className="q-line dim mt-6">
						{failed
							? "The log could not be loaded. Check that Lanna is still running, then reload."
							: days
								? "No days yet. Each finished task shows up here."
								: "\u00a0"}
					</p>
				)}
			</main>
		</div>
	);
}
