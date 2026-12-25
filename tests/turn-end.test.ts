import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Agent } from "@earendil-works/pi-agent-core";
import { subscribe } from "../src/core/events.ts";
import {
	beginTurn,
	endTurn,
	isTurnRunning,
	rememberTurnFailure,
	settledTurnResponse,
} from "../src/server/turn/registry.ts";
import { runPiTurn, type PiTurnSpec } from "../src/server/turn/stream.ts";

const SAVE_FAILED = "The reply could not be saved.";

function tutorThatStops(crash?: Error): Agent {
	const listeners: ((event: object) => void)[] = [];
	return {
		state: { messages: [] },
		subscribe: (listener: (event: object) => void) => listeners.push(listener),
		abort: () => {},
		continue: async () => {
			await Promise.resolve();
			if (crash) throw crash;
			for (const listener of listeners) listener({ type: "agent_end", messages: [] });
		},
	} as unknown as Agent;
}

async function errorsShown(spec: Omit<PiTurnSpec, "agent">, crash?: Error): Promise<string[]> {
	const { error } = console;
	console.error = () => {};
	const stream = await new Response(runPiTurn({ agent: tutorThatStops(crash), ...spec }).subscribe()).text();
	console.error = error;
	const frames = stream.split("\n\n").filter(Boolean);
	assert.equal(frames.pop(), "data: [DONE]");
	return frames.flatMap((frame) => {
		const { type, errorText } = JSON.parse(frame.slice("data: ".length)) as { type: string; errorText: string };
		return type === "error" ? [errorText] : [];
	});
}

const failToSave = () => {
	throw new Error("disk full");
};

describe("the end of a reply", () => {
	it("is saved before the page hears that it is done", async () => {
		let saved = 0;
		assert.deepEqual(await errorsShown({ onFinish: () => void saved++ }), []);
		assert.equal(saved, 1);
	});

	it("frees the chat, then says the reply was not saved", async () => {
		const steps: string[] = [];
		const shown = await errorsShown({
			onFinish: failToSave,
			onSettleFailure: () => {
				steps.push("freed");
				throw new Error("cleanup failed too");
			},
			onSettleError: () => {
				steps.push("reported");
				return SAVE_FAILED;
			},
		});
		assert.deepEqual([steps, shown], [["freed", "reported"], [SAVE_FAILED]]);
	});

	it("shows one error when the model and the save both fail", async () => {
		let reported: string | undefined;
		const shown = await errorsShown(
			{
				onFinish: failToSave,
				onError: () => "The model stopped.",
				onSettleFailure: (_error, alreadyShown) => (reported = alreadyShown),
			},
			new Error("model crashed"),
		);
		assert.deepEqual([shown, reported], [["The model stopped."], "The model stopped."]);
	});
});

describe("one turn at a time", () => {
	it("refuses a second one, and announces only what happened", () => {
		const heard: string[] = [];
		const stop = subscribe(({ type }) => heard.push(`${type} ${isTurnRunning("chat_one")}`));
		assert.deepEqual([beginTurn("chat_one"), beginTurn("chat_one")], [true, false]);
		endTurn("chat_one");
		endTurn("chat_one");
		stop();
		assert.deepEqual(heard, ["turn-started true", "turn-settled false"]);
	});

	it("tells a page that comes late what went wrong, until the next turn", async () => {
		const seen = () => settledTurnResponse("chat_late").text();
		rememberTurnFailure("chat_late", SAVE_FAILED);
		assert.match(await seen(), /could not be saved/);
		assert.match(await seen(), /could not be saved/);
		beginTurn("chat_late");
		assert.doesNotMatch(await seen(), /could not be saved/);
		endTurn("chat_late");
	});
});
