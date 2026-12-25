import { emit } from "../../core/events.ts";
import { processWide } from "../../core/process-wide.ts";
import { TURN_DONE_FRAME, TURN_STREAM_HEADERS, turnFrame, type PiTurnHandle } from "./stream.ts";

const LOST_AFTER_MS = 30 * 60_000;

const running = processWide("turns.running", () => new Map<string, { startedAt: number; handle?: PiTurnHandle }>());
const failures = processWide("turns.failures", () => new Map<string, string>());

export function beginTurn(chatId: string): boolean {
	if (isTurnRunning(chatId)) return false;
	failures.delete(chatId);
	running.set(chatId, { startedAt: Date.now() });
	emit("turn-started", { chatId });
	return true;
}

export function registerTurn(chatId: string, handle: PiTurnHandle): void {
	running.set(chatId, { startedAt: Date.now(), handle });
}

export function endTurn(chatId: string): void {
	if (running.delete(chatId)) emit("turn-settled", { chatId });
}

export function isTurnRunning(chatId: string): boolean {
	const turn = running.get(chatId);
	if (turn && Date.now() - turn.startedAt > LOST_AFTER_MS) running.delete(chatId);
	return running.has(chatId);
}

export function runningTurn(chatId: string): PiTurnHandle | undefined {
	return running.get(chatId)?.handle;
}

export function abortTurn(chatId: string): boolean {
	const handle = runningTurn(chatId);
	handle?.abort();
	return handle !== undefined;
}

export function rememberTurnFailure(chatId: string, errorText: string): void {
	failures.set(chatId, errorText);
}

export function turnFailure(chatId: string): string | undefined {
	return failures.get(chatId);
}

export function clearTurnFailure(chatId: string): void {
	failures.delete(chatId);
}

export function settledTurnResponse(chatId: string): Response {
	const errorText = turnFailure(chatId);
	const notice = errorText === undefined ? "" : turnFrame({ type: "error", errorText });
	return new Response(notice + turnFrame({ type: "turn-settled" }) + TURN_DONE_FRAME, { headers: TURN_STREAM_HEADERS });
}
