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

function SessionStatus({ busy }: { busy: boolean }) {
	if (!busy) return null;
	return <BrailleSpinner />;
}

function sessionMeta(chat: ChatListItem): string {
	if (chat.compacting) return `Summarizing the chat · ${timeAgo(chat.updatedAt)}`;
	if (chat.kind === "practice" && chat.pendingProblem) {
		return `Problem waiting · ${timeAgo(chat.updatedAt)}`;
	}
	if (chat.busy) return "Working…";
	return timeAgo(chat.updatedAt);
}

const SESSION_LONG_PRESS_MS = 450;
const SESSION_LONG_PRESS_MOVE_PX = 8;

export function SessionRow({
	chat,
	active,
	onOpen,
	kbdSelected = false,
	onContextMenu,
	onLongPress,
	selectMode = false,
	selected = false,
}: {
	chat: ChatListItem;
	active: boolean;
	onOpen: (event: React.MouseEvent<HTMLButtonElement>) => void;
	selectMode?: boolean;
	selected?: boolean;
	kbdSelected?: boolean;
	onContextMenu?: (event: React.MouseEvent<HTMLButtonElement>) => void;
	onLongPress?: (anchor: HTMLButtonElement) => void;
}) {
	const pressTimerRef = useRef<number | undefined>(undefined);
	const pressOriginRef = useRef<{ x: number; y: number } | null>(null);
	const swallowClickRef = useRef(false);

	const clearLongPress = () => {
		window.clearTimeout(pressTimerRef.current);
		pressTimerRef.current = undefined;
		pressOriginRef.current = null;
	};

	useEffect(() => () => clearLongPress(), []);

	return (
		<button
			type="button"
			onClick={(event) => {
				if (swallowClickRef.current) {
					swallowClickRef.current = false;
					event.preventDefault();
					return;
				}
				onOpen(event);
			}}
			onContextMenu={onContextMenu}
			onPointerDown={(event) => {
				if (event.pointerType !== "touch" || selectMode || !onLongPress) return;
				const anchor = event.currentTarget;
				pressOriginRef.current = { x: event.clientX, y: event.clientY };
				window.clearTimeout(pressTimerRef.current);
				pressTimerRef.current = window.setTimeout(() => {
					pressTimerRef.current = undefined;
					pressOriginRef.current = null;
					swallowClickRef.current = true;
					onLongPress(anchor);
				}, SESSION_LONG_PRESS_MS);
			}}
			onPointerMove={(event) => {
				const origin = pressOriginRef.current;
				if (!origin) return;
				if (Math.hypot(event.clientX - origin.x, event.clientY - origin.y) > SESSION_LONG_PRESS_MOVE_PX) {
					clearLongPress();
				}
			}}
			onPointerUp={clearLongPress}
			onPointerCancel={clearLongPress}
			data-testid={kbdSelected ? "session-row-kbd" : "session-row"}
			aria-pressed={selectMode ? selected : undefined}
			className={cn(
				"relative mb-0.5 flex w-full select-none items-center gap-2 rounded-lg px-2.5 py-1.5 text-left transition-colors [-webkit-touch-callout:none] hover:bg-accent",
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
				<span className="block truncate font-prose text-[14px] leading-5">{chat.title}</span>
				<span className="block text-xs text-muted-foreground">{sessionMeta(chat)}</span>
			</span>
			{chat.kind === "practice" && (
				<MessagesSquareIcon className="size-3.5 shrink-0 text-muted-foreground" aria-label="Practice chat" />
			)}
		</button>
	);
}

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
							e.stopPropagation();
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
