"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { AlarmClockIcon, CheckIcon, MessagesSquareIcon } from "lucide-react";
import { BrailleSpinner } from "@/components/braille-spinner";
import { CapLabel } from "@/components/ui/cap-label";
import { cn } from "@/lib/utils";
import { nextAlarmOccurrence, timeAgo } from "@/src/core";
import type { ChatListItem } from "@/src/core";
import { getCachedAlarmSettings, subscribeAlarmSettings } from "@/components/alarm/alarm-bus";

/**
 * The row's status indicator (owner, minimal-color round): the braille
 * spinner, ONLY while a teach turn is in flight — monochrome motion, the
 * terminal's own glyph, existing exactly as long as the work does and
 * vanishing the moment it ends. Every other state renders NOTHING:
 * phases only advance (all sessions end in Teaching — phase-as-signal was
 * decoration, now retired app-wide), and question-pending is the dominant
 * RESTING state of real sessions — a resting state has no scan value, so
 * the meta line's "Waiting for input" text carries it. Idle is the
 * absence of a signal, by design.
 */
function SessionStatus({ busy }: { busy: boolean }) {
	if (!busy) return null;
	return <BrailleSpinner />;
}

/** The row's second line: the state when a state exists (waiting/working),
 *  otherwise just how long ago. The message count is DROPPED (owner,
 *  typography round 5): it informed no decision — clutter. messageCount
 *  still rides the API payload, so this is a one-line flip back if it's
 *  ever wanted. */
function sessionMeta(chat: ChatListItem): string {
	if (chat.compacting) return `Summarizing the chat · ${timeAgo(chat.updatedAt)}`;
	if (chat.kind === "practice" && chat.pendingProblem) {
		return `Problem waiting · ${timeAgo(chat.updatedAt)}`;
	}
	if (chat.busy) return "Working…";
	return timeAgo(chat.updatedAt);
}

/**
 * One session row: the status spinner (only while working), then title +
 * state-aware meta. Exported for render tests — pure function of the
 * list item.
 */
export function SessionRow({
	chat,
	active,
	onOpen,
	kbdSelected = false,
	onContextMenu,
	selectMode = false,
	selected = false,
}: {
	chat: ChatListItem;
	active: boolean;
	/** The click: opens the chat, or toggles it while selecting (the parent reads the modifier keys). */
	onOpen: (e: React.MouseEvent<HTMLButtonElement>) => void;
	/** Bulk selection (archive or delete): rows show a checkbox and a click toggles. */
	selectMode?: boolean;
	selected?: boolean;
	/** Keyboard-cycle highlight (shortcut wave A: Alt+↑/↓ + Alt+Enter) —
	 *  visually distinct from the active session, which stays filled. */
	kbdSelected?: boolean;
	/** Right-click opens the context menu. */
	onContextMenu?: (e: React.MouseEvent<HTMLButtonElement>) => void;
}) {
	return (
		<button
			type="button"
			onClick={onOpen}
			onContextMenu={onContextMenu}
			data-testid={kbdSelected ? "session-row-kbd" : "session-row"}
			aria-pressed={selectMode ? selected : undefined}
			className={cn(
				"relative mb-0.5 flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left transition-colors hover:bg-accent",
				active && !selectMode && "bg-accent",
				selected && "bg-accent",
				kbdSelected && !active && "bg-accent/60 ring-1 ring-border",
			)}
		>
			{selectMode && (
				<span
					aria-hidden="true"
					data-testid="session-row-check"
					className={cn(
						"grid size-4 shrink-0 place-items-center rounded border",
						selected ? "border-foreground bg-foreground text-background" : "border-muted-foreground/60",
					)}
				>
					{selected && <CheckIcon className="size-3" strokeWidth={3} />}
				</span>
			)}
			<SessionStatus busy={chat.busy || chat.compacting} />
			<span className="min-w-0 flex-1">
				{/* Titles are the learner's/teacher's WORDS — Source Sans 3, the
				    same voice the words were typed in (every input is lanna-prose);
				    the meta line below stays JetBrains Mono (machine data). One
				    rule, finally applied to the picker too (owner, typography
				    round): mono = chrome, Source Sans = human words. */}
				<span className="block truncate font-prose text-[14px] leading-5">{chat.title}</span>
				<span className="block text-xs text-muted-foreground">{sessionMeta(chat)}</span>
			</span>
			{/* The dumbbell rides the FAR RIGHT (owner round 6, 2026-10-05) —
			    was left of the name; right-aligned keeps the titles flush with
			    the teaching rows and reads cleaner. */}
			{chat.kind === "practice" && (
				<MessagesSquareIcon className="size-3.5 shrink-0 text-muted-foreground" aria-label="Practice chat" />
			)}
		</button>
	);
}

/** The inline-rename row (wave 6): same geometry as SessionRow, but the
 *  title line becomes a text input — select-all on entry (the click means
 *  "replace", the header rename's rule), Enter/blur commits, Esc discards.
 *  The meta line stays so the row never changes height mid-edit. */
export function RenameRow({
	chat,
	onCommit,
	onCancel,
}: {
	chat: ChatListItem;
	onCommit: (next: string) => void;
	onCancel: () => void;
}) {
	const [draft, setDraft] = useState(chat.title);
	const inputRef = useRef<HTMLInputElement | null>(null);
	useEffect(() => {
		const el = inputRef.current;
		if (el) {
			el.focus();
			el.select();
		}
	}, []);
	return (
		<div
			data-testid="session-rename-row"
			className="relative mb-0.5 flex w-full items-center rounded-lg bg-accent px-2.5 py-1.5"
		>
			{/* NOTHING MOVES (owner, polish round): an idle row renders no
			    status spacer (SessionStatus is null when not busy), so the
			    title starts at the row's own px-3 — 12px in. The old rename
			    row always carried a 14px spacer + gap + the input's border
			    and padding, landing the text ~41px in (and the meta with
			    it). The input here is borderless and padding-free at the
			    exact title x; the underline is the only editing cue. */}
			<span className="flex min-w-0 w-full flex-col">
				<input
					ref={inputRef}
					value={draft}
					spellCheck={false}
					onChange={(e) => setDraft(e.target.value)}
					onBlur={() => onCommit(draft)}
					onKeyDown={(e) => {
						if (e.key === "Enter") e.currentTarget.blur();
						if (e.key === "Escape") {
							e.stopPropagation(); // discard, not also the sidebar/chat chains
							onCancel();
						}
					}}
					aria-label="Rename chat"
					data-testid="session-rename-input"
					className="lanna-input w-full min-w-0 truncate border-0 border-b border-border bg-transparent px-0 text-foreground outline-none"
				/>
				<span className="block truncate text-xs text-muted-foreground">{sessionMeta(chat)}</span>
			</span>
		</div>
	);
}

export function AlarmSidebarRow({ active, onNavigate }: { active: boolean; onNavigate: () => void }) {
	const [nextTime, setNextTime] = useState<string | null>(() => {
		const cached = getCachedAlarmSettings();
		return cached ? (nextAlarmOccurrence(cached.alarms, new Date())?.alarm.time ?? null) : null;
	});

	useEffect(() => {
		const sync = () => {
			const cached = getCachedAlarmSettings();
			setNextTime(cached ? (nextAlarmOccurrence(cached.alarms, new Date())?.alarm.time ?? null) : null);
		};
		sync();
		return subscribeAlarmSettings(sync);
	}, []);

	return (
		<Link
			href="/alarm"
			onClick={onNavigate}
			data-testid="alarm-entry"
			aria-current={active ? "page" : undefined}
			className={cn(
				"flex h-9 w-full items-center gap-2.5 rounded-lg px-2.5 text-sm font-semibold transition-colors hover:bg-accent hover:text-foreground",
				active ? "bg-accent text-foreground" : "text-muted-foreground",
			)}
		>
			<AlarmClockIcon className="size-[18px]" />
			<CapLabel>Wake-up alarm</CapLabel>
			{nextTime && (
				<CapLabel className="ml-auto text-xs tabular-nums text-teal" data-testid="alarm-next-badge">
					{nextTime}
				</CapLabel>
			)}
		</Link>
	);
}
