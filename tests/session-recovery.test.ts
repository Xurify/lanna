import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { model, sseResponse, turnFetch } from "./helpers/session-wire.ts";

const realFetch = globalThis.fetch;
afterEach(() => {
	globalThis.fetch = realFetch;
});

const CONNECTION_DROPPED = "The connection dropped before the turn completed.";

const truncated = () =>
	sseResponse({ type: "message_start", message: { role: "assistant", content: [{ type: "text", text: "partial" }] } });

const completed = () =>
	sseResponse(
		{ type: "message_start", message: { role: "assistant", content: [{ type: "text", text: "complete" }] } },
		{
			type: "message_end",
			message: { role: "assistant", content: [{ type: "text", text: "complete" }], stopReason: "stop" },
		},
		"[DONE]",
	);

describe("recovering a cut-off stream", () => {
	it("reattaches once on truncation, stops on a second drop without re-posting, and surfaces non-drop errors", async () => {
		let streams = 0;
		const recovered = model({
			fetch: turnFetch({ userText: "go", stream: () => (++streams === 1 ? truncated() : completed()) }),
		});
		await recovered.send({ type: "text", text: "go" });
		assert.equal(streams, 2);
		assert.equal(recovered.status, "ready");
		assert.equal(recovered.getState().nativeMessages.filter((entry) => entry.role === "assistant").length, 1);
		assert.equal(recovered.getState().messages.at(-1)!.parts.at(-1)!.text, "complete");

		let doubleDropStreams = 0;
		let posts = 0;
		const dropped = model({
			fetch: turnFetch({
				stream: () => {
					doubleDropStreams += 1;
					return truncated();
				},
				onPost: () => {
					posts += 1;
				},
			}),
		});
		await dropped.send({ type: "text", text: "go" });
		assert.equal(posts, 1);
		assert.equal(doubleDropStreams, 2);
		assert.equal(dropped.status, "error");
		assert.equal(dropped.getState().error?.message, CONNECTION_DROPPED);

		let appErrorStreams = 0;
		const appFailure = model({
			fetch: turnFetch({
				stream: () => {
					appErrorStreams += 1;
					return completed();
				},
			}),
		});
		appFailure.applyWireEvent = () => {
			throw new Error("synthetic event application failure");
		};
		await appFailure.send({ type: "text", text: "go" });
		assert.equal(appErrorStreams, 1);
		assert.equal(appFailure.getState().error?.message, "synthetic event application failure");

		let malformedStreams = 0;
		const malformed = model({
			fetch: turnFetch({
				stream: () => {
					malformedStreams += 1;
					return new Response("data: {broken}\n\n");
				},
			}),
		});
		await malformed.send({ type: "text", text: "go" });
		assert.equal(malformedStreams, 1);
		assert.notEqual(malformed.getState().error?.message, CONNECTION_DROPPED);
	});

	it("ignores recovery from a superseded stream so it cannot overwrite the active replacement", async () => {
		let streams = 0;
		let closeFirst!: () => void;
		let beganReading!: () => void;
		const reading = new Promise<void>((resolve) => {
			beganReading = resolve;
		});
		const session = model({
			fetch: turnFetch({
				stream: () => {
					streams += 1;
					if (streams > 1) return completed();
					return new Response(
						new ReadableStream(
							{
								start(controller) {
									closeFirst = () => controller.close();
								},
								pull() {
									beganReading();
								},
							},
							{ highWaterMark: 0 },
						),
					);
				},
			}),
		});
		const first = session.resumeStream(false);
		await reading;
		await session.resumeStream(false);
		closeFirst();
		await first;
		assert.equal(streams, 2);
		assert.equal(session.status, "ready");
		assert.equal(session.getState().error, null);
		assert.equal(session.getState().messages.at(-1)!.parts.at(-1)!.text, "complete");
	});
});
