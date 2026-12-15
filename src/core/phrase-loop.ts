import type { CheatRow, CheatSection } from "./cheatsheets.ts";

export type LoopPace = "slow-then-normal" | "normal";

export interface LoopItem {
	sectionId: string;
	sectionTitle: string;
	rowIndex: number;
	row: CheatRow;
}

export interface LoopPass {
	slow: boolean;
}

// Kjellin recommends 600 to 800 ms between readings (docs/research/shadowing.md).
export const BETWEEN_PASSES_MS = 700;
const REPEAT_ROOM_MIN_MS = 1500;
const REPEAT_ROOM_MAX_MS = 8000;

export function loopItems(sections: ReadonlyArray<CheatSection>, matches = sections): LoopItem[] {
	const selected = matches === sections ? null : new Set(matches.flatMap((section) => section.rows));
	return sections.flatMap((section) =>
		section.rows
			.map((row, rowIndex) => ({ sectionId: section.id, sectionTitle: section.title, rowIndex, row }))
			.filter(({ row }) => row.text.trim().length > 0 && (!selected || selected.has(row))),
	);
}

export function loopPasses(pace: LoopPace): LoopPass[] {
	return pace === "slow-then-normal" ? [{ slow: true }, { slow: false }] : [{ slow: false }];
}

export function repeatRoomMs(spokenMs: number): number {
	const room = Math.round(spokenMs * 1.1 + 400);
	return Math.min(REPEAT_ROOM_MAX_MS, Math.max(REPEAT_ROOM_MIN_MS, room));
}

export function nextLoopIndex(index: number, length: number, step: 1 | -1): number {
	if (length === 0) return 0;
	return (((index + step) % length) + length) % length;
}
