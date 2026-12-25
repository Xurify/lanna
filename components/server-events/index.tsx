"use client";

import { createContext, useContext, useEffect, useEffectEvent, useState, type ReactNode } from "react";
import { ServerChannel, openStream } from "@/components/server-events/channel";
import { connectWhileVisible, repeatWhileVisible } from "@/components/server-events/while-visible";
import type { ServerEventType, ServerEvents } from "@/src/core";

const SETTLE_MS = 250;
const CHECK_EVERY_MS = 30_000;

const Channel = createContext(new ServerChannel());

export function ServerEventsProvider({ children }: { children: ReactNode }) {
	const [channel] = useState(() => new ServerChannel());
	useEffect(() => connectWhileVisible(() => openStream(channel)), [channel]);
	return <Channel value={channel}>{children}</Channel>;
}

export function useServerEvent<Type extends ServerEventType>(
	type: Type,
	listener: (payload: ServerEvents[Type]) => void,
): void {
	const channel = useContext(Channel);
	const heard = useEffectEvent(listener);
	useEffect(() => channel.on(type, (payload) => heard(payload)), [channel, type]);
}

export function useServerOpen(listener: () => void): void {
	const channel = useContext(Channel);
	const opened = useEffectEvent(listener);
	useEffect(() => channel.onOpen(() => opened()), [channel]);
}

interface RefreshOptions {
	working?: boolean;
	alwaysOnReconnect?: boolean;
}

export function useServerRefresh(type: ServerEventType, refresh: () => void, options: RefreshOptions = {}): void {
	const { working = false, alwaysOnReconnect = false } = options;
	const channel = useContext(Channel);
	const run = useEffectEvent(refresh);
	const wantsReconnect = useEffectEvent(() => working || alwaysOnReconnect);

	useEffect(() => {
		let pending: ReturnType<typeof setTimeout> | undefined;
		const runSoon = () => {
			clearTimeout(pending);
			pending = setTimeout(() => run(), SETTLE_MS);
		};
		const offEvent = channel.on(type, runSoon);
		const offOpen = channel.onOpen(() => {
			if (wantsReconnect()) runSoon();
		});
		return () => {
			clearTimeout(pending);
			offEvent();
			offOpen();
		};
	}, [channel, type]);

	useEffect(() => (working ? repeatWhileVisible(() => run(), CHECK_EVERY_MS) : undefined), [working]);
}
