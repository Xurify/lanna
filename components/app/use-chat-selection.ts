import { useEffect, useEffectEvent, useState, type MouseEvent } from "react";
import type { ChatListItem } from "@/src/core";

export function useChatSelection(listed: readonly ChatListItem[], paused: boolean) {
	const [selecting, setSelecting] = useState(false);
	const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
	const [lastPicked, setLastPicked] = useState<string | null>(null);

	const stop = () => {
		setSelecting(false);
		setPicked(new Set());
		setLastPicked(null);
	};
	const escaped = useEffectEvent((event: KeyboardEvent) => {
		if (event.key !== "Escape" || event.target instanceof HTMLInputElement) return;
		event.stopPropagation();
		stop();
	});
	useEffect(() => {
		if (!selecting || paused) return;
		const onKeyDown = (event: KeyboardEvent) => escaped(event);
		document.addEventListener("keydown", onKeyDown);
		return () => document.removeEventListener("keydown", onKeyDown);
	}, [selecting, paused]);

	const pickThrough = (chat: ChatListItem) => {
		const ends = [listed.findIndex((other) => other.id === lastPicked), listed.indexOf(chat)];
		const range = listed.slice(Math.min(...ends), Math.max(...ends) + 1);
		setPicked(new Set([...picked, ...range.map((other) => other.id)]));
	};
	const toggle = (chat: ChatListItem) => {
		const next = new Set(picked);
		if (!next.delete(chat.id)) next.add(chat.id);
		setPicked(next);
		setLastPicked(chat.id);
	};
	const tookClick = (event: MouseEvent, chat: ChatListItem): boolean => {
		if (!selecting && !event.shiftKey && !event.ctrlKey && !event.metaKey) return false;
		setSelecting(true);
		if (event.shiftKey && lastPicked !== null) pickThrough(chat);
		else toggle(chat);
		return true;
	};

	const all = listed.length > 0 && listed.every((chat) => picked.has(chat.id));
	return {
		selecting,
		start: () => setSelecting(true),
		stop,
		tookClick,
		has: (chat: ChatListItem) => picked.has(chat.id),
		chats: listed.filter((chat) => picked.has(chat.id)),
		all,
		toggleAll: () => setPicked(new Set(all ? [] : listed.map((chat) => chat.id))),
	};
}
