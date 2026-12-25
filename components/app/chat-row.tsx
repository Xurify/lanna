import { useRef, type MouseEvent } from "react";
import { CheckIcon } from "lucide-react";
import { WritingMark } from "@/components/ui/writing-mark";
import { cn } from "@/lib/utils";
import { timeAgo, type ChatListItem } from "@/src/core";

const LONG_PRESS_MS = 450;
const STILL_WITHIN_PIXELS = 8;

function useLongPress(onLongPress: (element: HTMLButtonElement) => void, enabled: boolean) {
	const press = useRef<{ x: number; y: number; timer: number } | null>(null);
	const handled = useRef(false);
	const release = () => {
		window.clearTimeout(press.current?.timer);
		press.current = null;
	};
	return {
		tookClick: () => {
			const took = handled.current;
			handled.current = false;
			return took;
		},
		handlers: {
			onPointerDown: (event: React.PointerEvent<HTMLButtonElement>) => {
				handled.current = false;
				if (event.pointerType !== "touch" || !enabled) return;
				const row = event.currentTarget;
				const timer = window.setTimeout(() => {
					release();
					handled.current = true;
					onLongPress(row);
				}, LONG_PRESS_MS);
				press.current = { x: event.clientX, y: event.clientY, timer };
			},
			onPointerMove: (event: React.PointerEvent) => {
				const start = press.current;
				if (start && Math.hypot(event.clientX - start.x, event.clientY - start.y) > STILL_WITHIN_PIXELS) release();
			},
			onPointerUp: release,
			onPointerCancel: release,
		},
	};
}

interface ChatRowProps {
	chat: ChatListItem;
	current: boolean;
	highlighted: boolean;
	selecting: boolean;
	selected: boolean;
	onOpen: (event: MouseEvent) => void;
	onMenu: (row: HTMLButtonElement) => void;
}

export function ChatRow({ chat, current, highlighted, selecting, selected, onOpen, onMenu }: ChatRowProps) {
	const longPress = useLongPress(onMenu, !selecting);
	return (
		<button
			type="button"
			{...longPress.handlers}
			onClick={(event) => {
				if (!longPress.tookClick()) onOpen(event);
			}}
			onContextMenu={(event) => {
				event.preventDefault();
				onMenu(event.currentTarget);
			}}
			data-testid="chat-row"
			data-highlighted={highlighted || undefined}
			aria-current={current ? "page" : undefined}
			aria-pressed={selecting ? selected : undefined}
			className={cn(
				"flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-start transition-colors select-none [-webkit-touch-callout:none] hover:bg-accent",
				(selected || (current && !selecting)) && "bg-accent",
				highlighted && "bg-accent/60 ring-1 ring-border",
			)}
		>
			{selecting && (
				<span
					aria-hidden="true"
					className={cn(
						"grid size-4 shrink-0 place-items-center rounded border",
						selected ? "border-foreground bg-foreground text-background" : "border-ink-3",
					)}
				>
					{selected && <CheckIcon className="size-3" strokeWidth={3} />}
				</span>
			)}
			{(chat.busy || chat.compacting) && <WritingMark label="Working" />}
			<span className="min-w-0 flex-1">
				<span className="block truncate font-prose text-sm leading-5">{chat.title}</span>
				<span className="block text-xs text-ink-3">{chatStatus(chat)}</span>
			</span>
		</button>
	);
}

function chatStatus(chat: ChatListItem): string {
	if (chat.compacting) return "Taking notes on the chat…";
	return chat.busy ? "Writing…" : timeAgo(chat.updatedAt);
}

interface RenameChatRowProps {
	chat: ChatListItem;
	onRename: (title: string) => void;
	onCancel: () => void;
}

export function RenameChatRow({ chat, onRename, onCancel }: RenameChatRowProps) {
	return (
		<div className="rounded-lg bg-accent px-2.5 py-1.5">
			<input
				// React focuses an autoFocus field when it mounts and leaves its text unselected.
				autoFocus
				onFocus={(event) => event.target.select()}
				defaultValue={chat.title}
				spellCheck={false}
				onBlur={(event) => onRename(event.target.value)}
				onKeyDown={(event) => {
					if (event.key === "Enter") event.currentTarget.blur();
					if (event.key !== "Escape") return;
					event.stopPropagation();
					onCancel();
				}}
				aria-label="Rename chat"
				className="lanna-input w-full border-b border-line-2 bg-transparent font-prose text-sm leading-5 text-foreground outline-none"
			/>
			<span className="block text-xs text-ink-3">{chatStatus(chat)}</span>
		</div>
	);
}
