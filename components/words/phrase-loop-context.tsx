"use client";

import dynamic from "next/dynamic";
import { createContext, useContext, useState } from "react";
import type { LoopItem } from "@/src/core";

const PhraseLoopPlayer = dynamic(() => import("./phrase-loop-player").then((mod) => mod.PhraseLoopPlayer));

export interface PhraseQueue {
	sheetId: string;
	sheetTitle: string;
	query: string;
	items: LoopItem[];
	tag?: string;
	code?: string;
}

const PhraseLoopContext = createContext<{
	queue: PhraseQueue | null;
	current: LoopItem | undefined;
	playing: boolean;
	start: (queue: PhraseQueue) => void;
	close: () => void;
} | null>(null);

export function usePhraseLoop() {
	const loop = useContext(PhraseLoopContext);
	if (!loop) throw new Error("PhraseLoopProvider is missing");
	return loop;
}

export function PhraseLoopProvider({ children }: { children: React.ReactNode }) {
	const [queue, setQueue] = useState<PhraseQueue | null>(null);
	const [index, setIndex] = useState(0);
	const [playing, setPlaying] = useState(false);
	const close = () => {
		setPlaying(false);
		setQueue(null);
	};
	const start = (next: PhraseQueue) => {
		setIndex(0);
		setQueue(next);
	};
	return (
		<PhraseLoopContext.Provider value={{ queue, current: queue?.items[index], playing, start, close }}>
			{children}
			{queue && (
				<PhraseLoopPlayer
					key={JSON.stringify([queue.sheetId, queue.query])}
					{...queue}
					index={index}
					setIndex={setIndex}
					onPlayingChange={setPlaying}
					onClose={close}
				/>
			)}
		</PhraseLoopContext.Provider>
	);
}
