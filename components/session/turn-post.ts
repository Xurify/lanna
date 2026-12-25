import type { ChatInput } from "../../src/core";
import { chatPath, jsonPost, type Fetch } from "./http";

const BUSY = 409;

export interface BusyTurnTiming {
	checkEveryMs: number;
	giveUpAfterMs: number;
}

export const BUSY_TURN_TIMING: BusyTurnTiming = { checkEveryMs: 500, giveUpAfterMs: 30_000 };

export async function postTurnInput(
	fetchImplementation: Fetch,
	chatId: string,
	input: ChatInput,
	{ checkEveryMs, giveUpAfterMs }: BusyTurnTiming,
): Promise<Response> {
	const request = jsonPost({ chatId, input });
	const post = () => fetchImplementation("/api/chat", request);
	let response = await post();
	for (let waited = 0; response.status === BUSY && waited < giveUpAfterMs; waited += checkEveryMs) {
		await new Promise((resolve) => setTimeout(resolve, checkEveryMs));
		if (await turnIsIdle(fetchImplementation, chatId)) response = await post();
	}
	return response;
}

async function turnIsIdle(fetchImplementation: Fetch, chatId: string): Promise<boolean> {
	try {
		const response = await fetchImplementation(chatPath(chatId, "/turn"));
		const turn = response.ok ? ((await response.json()) as { turnInFlight?: boolean }) : { turnInFlight: true };
		return turn.turnInFlight !== true;
	} catch {
		return false;
	}
}
