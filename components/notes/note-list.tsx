"use client";

import Link from "next/link";
import { LinkIcon, PlayIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { noteHeading, noteVideo, plainText, type Note } from "@/src/core";

const DAY_MS = 86_400_000;

function startOfDay(date: Date): number {
	return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

function dayGroup(iso: string, now = new Date()): string {
	const days = Math.round((startOfDay(now) - startOfDay(new Date(iso))) / DAY_MS);
	if (days <= 0) return "Today";
	if (days === 1) return "Yesterday";
	if (days < 7) return "This week";
	return new Date(iso).toLocaleDateString("en-US", { month: "long", year: "numeric" });
}

function shortWhen(iso: string, now = new Date()): string {
	const date = new Date(iso);
	const days = Math.round((startOfDay(now) - startOfDay(date)) / DAY_MS);
	if (days <= 0) return date.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
	if (days < 7) return date.toLocaleDateString("en-US", { weekday: "short" });
	return date.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

function snippet(note: Note): string {
	const lines = plainText(note.body)
		.split("\n")
		.map((line) => line.trim())
		.filter(Boolean);
	return (note.title?.trim() ? lines : lines.slice(1)).join(" · ");
}

export function NoteList({
	notes,
	selectedId,
	onSelect,
	hrefFor,
}: {
	notes: Note[];
	selectedId?: string | null;
	onSelect?: (id: string) => void;
	hrefFor?: (id: string) => string;
}) {
	const groups: Array<{ label: string; notes: Note[] }> = [];
	for (const note of notes) {
		const label = dayGroup(note.updatedAt);
		const last = groups.at(-1);
		if (last?.label === label) last.notes.push(note);
		else groups.push({ label, notes: [note] });
	}
	return (
		<div className="flex flex-col gap-4" data-testid="notes-list">
			{groups.map((group) => (
				<section key={group.label} aria-label={group.label}>
					<h2 className="mb-1 px-3 font-ui text-[12.5px] font-[600] text-ink-3">{group.label}</h2>
					<ul className="flex flex-col gap-0.5">
						{group.notes.map((note) => {
							const active = note.id === selectedId;
							const rest = snippet(note);
							const hasVideo = !!noteVideo(note);
							const linkCount = note.links?.length ?? 0;
							const inner = (
								<>
									<span className="flex items-baseline gap-2">
										<span className="min-w-0 flex-1 truncate font-ui text-[15px] font-[600] text-foreground">
											{noteHeading(note)}
										</span>
										<span className="shrink-0 font-ui text-[12px] tabular-nums text-ink-3">
											{shortWhen(note.updatedAt)}
										</span>
									</span>
									<span className="mt-0.5 flex items-center gap-1.5">
										{hasVideo ? (
											<PlayIcon
												className="size-3 shrink-0 translate-x-[0.5px] fill-current text-teal-2"
												strokeWidth={0}
												aria-label="Has a video"
											/>
										) : linkCount > 0 ? (
											<LinkIcon className="size-3 shrink-0 text-teal-2" strokeWidth={2} aria-label="Has links" />
										) : null}
										<span className="min-w-0 truncate font-prose text-[13.5px] text-ink-3">
											{rest || note.links?.[0]?.title || "No text yet"}
										</span>
									</span>
								</>
							);
							const cls = cn(
								"block w-full rounded-xl px-3 py-2.5 text-left transition-colors",
								active ? "bg-well" : "hover:bg-well/60",
							);
							return (
								<li key={note.id}>
									{hrefFor ? (
										<Link href={hrefFor(note.id)} className={cls} data-testid="notes-row">
											{inner}
										</Link>
									) : (
										<button
											type="button"
											onClick={() => onSelect?.(note.id)}
											aria-current={active ? "true" : undefined}
											className={cls}
											data-testid="notes-row"
										>
											{inner}
										</button>
									)}
								</li>
							);
						})}
					</ul>
				</section>
			))}
		</div>
	);
}
