import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { absorbed } from "../components/session/absorb.ts";
import { SessionModel } from "../components/session/model.ts";
import type { LannaMessage } from "../src/core/chat-messages.ts";
import { projectView } from "../src/core/index.ts";
import { asked, call, replied } from "./helpers/chat-record.ts";

function drawingState(messages: LannaMessage[], streaming: string[] = []) {
	const live = { executions: new Map(), inFlight: true, streamingIds: new Set(streaming) };
	return projectView(messages, live)
		.flatMap((message) => message.parts)
		.find((part) => part.type === "tool-draw")?.state;
}

describe("what a learner sees while a turn runs", () => {
	const reply = replied([call("draw", { brief: "a man near a book" })], { id: "reply" });

	it("shows a call as being written only while its own reply streams", () => {
		assert.equal(drawingState([asked("Draw it"), reply], ["reply"]), "input-streaming");
		assert.equal(drawingState([asked("Draw it"), reply]), "input-available");
	});

	it("swaps the message it sent for the server's copy, never showing both", () => {
		const greeting = replied("Ahoj!");
		const session = new SessionModel({ chatId: "chat_x", initialMessages: [greeting] });
		const sent = asked("Ako sa máš?", "c_sent");
		session.applyWireEvent({ type: "message_start", message: sent });
		session.adoptRecord([greeting, asked("Ako sa máš?", "saved")]);
		const mine = session.getState().nativeMessages.filter((message) => message.role === "user");
		assert.deepEqual(
			mine.map((message) => message.id),
			["saved"],
		);
	});

	it("matches a sent message by what it says and never drops one the server named", () => {
		const sent = asked("Ako sa máš?", "c_sent");
		assert.ok(absorbed(sent, [asked("Ako sa máš?", "saved")]));
		assert.ok(!absorbed(sent, [asked("Ahoj", "saved")]));
		assert.ok(!absorbed(asked("Ako sa máš?", "saved"), [sent]));
	});
});
