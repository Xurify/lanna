import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useServerEvent, useServerResync } from "@/components/server-events";
import type { ChatListItem } from "@/src/core";

const SETTLE_MS = 250;

async function saveChat(id: string, change: { title: string } | { archived: boolean }): Promise<boolean> {
	try {
		const response = await fetch(`/api/chats/${id}`, {
			method: "PUT",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify(change),
		});
		return response.ok;
	} catch {
		return false;
	}
}

export function useChatList(visible: boolean) {
	const [chats, setChats] = useState<ChatListItem[] | null>(null);
	const pathname = usePathname();
	const router = useRouter();
	const newestRequest = useRef(0);
	const pending = useRef<ReturnType<typeof setTimeout>>(undefined);

	const load = useCallback(async () => {
		const request = ++newestRequest.current;
		const list = await fetch("/api/chats", { cache: "no-store" })
			.then((response) => response.json() as Promise<{ chats: ChatListItem[] }>)
			.then((body) => body.chats)
			.catch(() => null);
		if (request === newestRequest.current) setChats((shown) => list ?? shown ?? []);
	}, []);
	const loadSoon = useCallback(() => {
		clearTimeout(pending.current);
		pending.current = setTimeout(() => void load(), SETTLE_MS);
	}, [load]);
	const change = useCallback((ids: readonly string[], fields: Partial<ChatListItem>) => {
		setChats((shown) => shown?.map((chat) => (ids.includes(chat.id) ? { ...chat, ...fields } : chat)) ?? null);
	}, []);

	useEffect(() => () => clearTimeout(pending.current), []);
	useEffect(() => {
		if (visible) void load();
	}, [visible, load]);
	useServerEvent("chats-changed", loadSoon);
	useServerEvent("turn-started", loadSoon);
	useServerEvent("turn-settled", loadSoon);
	useServerEvent("compaction-changed", loadSoon);
	useServerResync(() => void load());

	useEffect(() => {
		const renamed = (event: Event) => {
			const { id, title } = (event as CustomEvent<{ id: string; title: string }>).detail;
			change([id], { title });
		};
		const turnChanged = (event: Event) => {
			const { id, running } = (event as CustomEvent<{ id: string; running: boolean }>).detail;
			change([id], { busy: running });
			if (!running) loadSoon();
		};
		window.addEventListener("lanna:chat-renamed", renamed);
		window.addEventListener("lanna:turn-state", turnChanged);
		return () => {
			window.removeEventListener("lanna:chat-renamed", renamed);
			window.removeEventListener("lanna:turn-state", turnChanged);
		};
	}, [change, loadSoon]);

	const rename = async (id: string, title: string) => {
		const next = title.trim();
		if (next !== "" && (await saveChat(id, { title: next }))) {
			window.dispatchEvent(new CustomEvent("lanna:chat-renamed", { detail: { id, title: next } }));
		}
	};
	const archive = async (ids: readonly string[], archived: boolean) => {
		change(ids, { archived });
		const saved = await Promise.all(ids.map((id) => saveChat(id, { archived })));
		if (saved.includes(false)) void load();
	};
	const forget = (ids: readonly string[]) => {
		setChats((shown) => shown?.filter((chat) => !ids.includes(chat.id)) ?? null);
		if (ids.some((id) => pathname === `/chat/${id}`)) router.push("/");
	};

	return { chats, rename, archive, forget };
}
