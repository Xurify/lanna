/**
 * Getting unstuck in a live talk: six communication strategies (Dörnyei
 * 1995; Nakatani 2005) the learner can reach for when a word or a sentence
 * will not come. The help shows the English to aim for and asks the learner
 * to find the words; the start of the line and then the whole line cost XP, and both
 * fade as the learner says the move on their own in later talks
 * (docs/research/getting-unstuck.md). The lines are per language in
 * curriculum/<language>/rescue.json. Pure and browser-safe.
 */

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
	/** The opening with the rest left out, shown before the whole line. */
	start: string;
	/** Word sequences that count as saying the move, matched without diacritics or punctuation. */
	keys: string[];
}

export interface RescueKit {
	language: string;
	source: string;
	lines: RescueLine[];
}

/** How much a move still shows: the start and the whole line, the start only, or the name only. */
export type RescueSupport = "whole" | "start" | "name";

/** The help a learner asked for in one talk, and the moves they said. */
export interface RescueRecord {
	said: RescueMoveId[];
	started: RescueMoveId[];
	shown: RescueMoveId[];
	/** The XP the help cost, priced when the talk was read. */
	cost?: number;
}

export const RESCUE_COST = { start: 1, whole: 2 } as const;

/** Talks a move must be said in without help (less the talks it was helped in) before its whole line, then its start at the usual price, stop being offered. */
export const RESCUE_FADE = { start: 1, name: 2 } as const;

/** Only the last talks count, so a move said once long ago does not stay faded. */
export const RESCUE_WINDOW = 10;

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

/** Whether a typed answer says the line's move, by the same keys the talk is read with. */
export function rescueAnswerSays(answer: string, line: RescueLine): boolean {
	return rescuesSaid([answer], [line]).length > 0 || fold(answer) === fold(line.text);
}

/** The moves said in a talk with no part of their line shown. */
export function ownMoves(record: RescueRecord): RescueMoveId[] {
	return record.said.filter((id) => !record.started.includes(id) && !record.shown.includes(id));
}

function helped(record: RescueRecord, id: RescueMoveId): boolean {
	return record.started.includes(id) || record.shown.includes(id);
}

/** A talk where the move was said unaided counts toward fading; a talk where its line was opened counts back. */
export function rescueSupport(history: ReadonlyArray<RescueRecord | undefined>): Record<RescueMoveId, RescueSupport> {
	const recent = history.slice(-RESCUE_WINDOW).filter((r): r is RescueRecord => !!r);
	const support = {} as Record<RescueMoveId, RescueSupport>;
	for (const id of RESCUE_MOVE_IDS) {
		const own = recent.filter((r) => ownMoves(r).includes(id)).length - recent.filter((r) => helped(r, id)).length;
		support[id] = own >= RESCUE_FADE.name ? "name" : own >= RESCUE_FADE.start ? "start" : "whole";
	}
	return support;
}

/** What opening a move's start costs: more once the learner has shown they can say it alone. */
export function rescueStartCost(support: RescueSupport): number {
	return support === "name" ? RESCUE_COST.whole : RESCUE_COST.start;
}

/** The XP a talk's help costs; the whole line includes its start. */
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
