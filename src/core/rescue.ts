// The six communication strategies for getting unstuck are from Dörnyei (1995) and Nakatani (2005).

import { foldDiacritics } from "./language.ts";

export type RescueMoveId = "hold" | "ask-word" | "describe" | "no-word" | "again" | "slower";

export const RESCUE_MOVES: ReadonlyArray<{ id: RescueMoveId; name: string }> = [
	{ id: "hold", name: "Hold the floor" },
	{ id: "ask-word", name: "Ask for the word" },
	{ id: "describe", name: "Describe it" },
	{ id: "no-word", name: "Say the word is missing" },
	{ id: "again", name: "Ask to hear it again" },
	{ id: "slower", name: "Ask them to slow down" },
];

export const RESCUE_MOVE_IDS: readonly RescueMoveId[] = RESCUE_MOVES.map((m) => m.id);

export interface RescueLine {
	move: RescueMoveId;
	text: string;
	en: string;
	start: string;
	keys: string[];
}

export interface RescueKit {
	language: string;
	source: string;
	lines: RescueLine[];
}

export type RescueSupport = "whole" | "start" | "name";

export interface RescueRecord {
	said: RescueMoveId[];
	started: RescueMoveId[];
	shown: RescueMoveId[];
	cost?: number;
}

export const RESCUE_COST = { start: 1, whole: 2 } as const;

const RESCUE_FADE = { start: 1, name: 2 } as const;

const RESCUE_WINDOW = 10;

function fold(text: string): string {
	return ` ${foldDiacritics(text.toLocaleLowerCase())
		.replace(/[^\p{L}\p{N}\s]/gu, " ")
		.replace(/\s+/g, " ")
		.trim()} `;
}

export function rescuesSaid(learnerTurns: readonly string[], lines: readonly RescueLine[]): RescueMoveId[] {
	const turns = learnerTurns.map(fold);
	const said = new Set<RescueMoveId>();
	for (const line of lines) {
		const keys = line.keys.map((k) => fold(k)).filter((k) => k.trim());
		if (turns.some((turn) => keys.some((key) => turn.includes(key)))) said.add(line.move);
	}
	return RESCUE_MOVE_IDS.filter((id) => said.has(id));
}

export function rescueAnswerSays(answer: string, line: RescueLine): boolean {
	return rescuesSaid([answer], [line]).length > 0 || fold(answer) === fold(line.text);
}

export function ownMoves(record: RescueRecord): RescueMoveId[] {
	return record.said.filter((id) => !record.started.includes(id) && !record.shown.includes(id));
}

function helped(record: RescueRecord, id: RescueMoveId): boolean {
	return record.started.includes(id) || record.shown.includes(id);
}

export function rescueSupport(history: ReadonlyArray<RescueRecord | undefined>): Record<RescueMoveId, RescueSupport> {
	const recent = history.slice(-RESCUE_WINDOW).filter((r): r is RescueRecord => !!r);
	const support = {} as Record<RescueMoveId, RescueSupport>;
	for (const id of RESCUE_MOVE_IDS) {
		const own = recent.filter((r) => ownMoves(r).includes(id)).length - recent.filter((r) => helped(r, id)).length;
		support[id] = own >= RESCUE_FADE.name ? "name" : own >= RESCUE_FADE.start ? "start" : "whole";
	}
	return support;
}

export function rescueStartCost(support: RescueSupport): number {
	return support === "name" ? RESCUE_COST.whole : RESCUE_COST.start;
}

export function rescueCost(record: RescueRecord, support: Partial<Record<RescueMoveId, RescueSupport>> = {}): number {
	const starts = record.started
		.filter((id) => !record.shown.includes(id))
		.reduce((sum, id) => sum + rescueStartCost(support[id] ?? "whole"), 0);
	return starts + record.shown.length * RESCUE_COST.whole;
}

export function rescueRecordOf(raw: unknown): RescueRecord | undefined {
	if (!raw || typeof raw !== "object") return undefined;
	const r = raw as Record<string, unknown>;
	const ids = (v: unknown) =>
		Array.isArray(v) ? RESCUE_MOVE_IDS.filter((id) => v.includes(id)) : ([] as RescueMoveId[]);
	return { said: ids(r.said), started: ids(r.started), shown: ids(r.shown) };
}
