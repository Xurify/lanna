import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import type { ChatInput } from "../src/core/input-events.ts";
import { model, partialUpdate, sseResponse, turnFetch, userRecord, type Fetch } from "./helpers/session-wire.ts";

const realFetch = globalThis.fetch;
afterEach(() => {
	globalThis.fetch = realFetch;
});

interface Call {
	url: string;
	body: string | undefined;
}

const TURN_PATH = "/api/chat";
const isTurnProbe = (url: string): boolean => /^\/api\/chats\/[^/]+\/turn$/.test(url);

function installTurnRoutes(routes: {
	post: (call: Call, attempt: number) => Response;
	turnInFlight?: (poll: number) => boolean;
}): Call[] {
	const calls: Call[] = [];
	let polls = 0;
	globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
		const url = String(input);
		calls.push({ url, body: init?.body as string | undefined });
		if (url === TURN_PATH && init?.method === "POST") {
			const attempt = calls.filter((call) => call.url === TURN_PATH).length;
			return routes.post(calls.at(-1)!, attempt);
		}
		if (isTurnProbe(url)) return Response.json({ turnInFlight: routes.turnInFlight?.(++polls) ?? false });
		throw new Error(`unexpected fetch: ${url}`);
	}) as Fetch;
	return calls;
}

describe("session sending contracts", () => {
	it("calls global fetch with globalThis receiver to avoid browser Illegal invocation", async () => {
		let calledOnGlobal = false;
		globalThis.fetch = function (this: unknown) {
			if (this !== globalThis) throw new TypeError("Failed to execute 'fetch' on 'Window': Illegal invocation");
			calledOnGlobal = true;
			return Promise.resolve(sseResponse("[DONE]"));
		} as typeof fetch;
		const response = await model().postInputEvent({ type: "text", text: "hi" });
		assert.equal(response.status, 200);
		assert.ok(calledOnGlobal);
	});

	it("retries 409 busy turns with byte-identical payload and gives up at the deadline", async () => {
		const event: ChatInput = { type: "text", text: "my question while the wake turn ran" };
		const calls = installTurnRoutes({
			post: (_call, attempt) =>
				attempt === 1 ? new Response("busy", { status: 409 }) : new Response("ok", { status: 200 }),
			turnInFlight: (poll) => poll <= 1,
		});
		const response = await model({ pollMs: 10, waitMaxMs: 100 }).postInputEvent(event);
		assert.equal(response.status, 200);
		const posts = calls.filter((call) => call.url === TURN_PATH);
		assert.equal(posts.length, 2);
		assert.equal(posts[1]!.body, posts[0]!.body);
		assert.equal(calls.filter((call) => call.url.startsWith("/api/chats/") && !isTurnProbe(call.url)).length, 0);

		const timedOutCalls = installTurnRoutes({
			post: () => new Response("busy", { status: 409 }),
			turnInFlight: () => true,
		});
		const busy = await model({ pollMs: 10, waitMaxMs: 100 }).postInputEvent({ type: "text", text: "q" });
		assert.equal(busy.status, 409);
		assert.ok(timedOutCalls.filter((call) => isTurnProbe(call.url)).length <= 15);
	});

	it("grows a streamed reply in one slot, ignores concurrent sends, and upserts live steers by id", async () => {
		let push: (event: unknown) => void = () => {};
		const encoder = new TextEncoder();
		const body = new ReadableStream<Uint8Array>({
			start(controller) {
				push = (event) =>
					controller.enqueue(
						encoder.encode(event === "[DONE]" ? "data: [DONE]\n\n" : `data: ${JSON.stringify(event)}\n\n`),
					);
			},
		});
		const posts: string[] = [];
		globalThis.fetch = turnFetch({
			userText: "go",
			onPost: (requestBody) => posts.push(requestBody),
			stream: () => new Response(body, { status: 200 }),
		});
		const session = model();
		const sending = session.send({ type: "text", text: "go" });
		await session.send({ type: "text", text: "ignored while busy" });
		assert.equal(posts.length, 1);

		const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
		push({ type: "message_start", message: { role: "assistant", content: [{ type: "thinking", thinking: "hmm" }] } });
		for (const text of ["Hel", "Hello world"]) {
			push(
				partialUpdate([
					{ type: "thinking", thinking: "hmm" },
					{ type: "text", text },
				]),
			);
			await settle();
		}
		const assistantsMid = session.getState().nativeMessages.filter((entry) => entry.role === "assistant");
		assert.equal(assistantsMid.length, 1);
		const slotId = (assistantsMid[0] as { id?: string }).id;
		assert.match(slotId ?? "", /^c_/);

		push({
			type: "message_end",
			message: {
				role: "assistant",
				content: [
					{ type: "thinking", thinking: "hmm" },
					{ type: "text", text: "Hello world" },
				],
				stopReason: "stop",
			},
		});
		push({ type: "agent_end", messages: [] });
		push("[DONE]");
		await sending;
		const assistantsFinal = session.getState().nativeMessages.filter((entry) => entry.role === "assistant");
		assert.equal(assistantsFinal.length, 1);
		assert.equal((assistantsFinal[0] as { id?: string }).id, slotId);

		const steerSession = model({ fetch: () => new Promise<Response>(() => {}) });
		steerSession.adoptRecord([userRecord("u1", "hello")]);
		void steerSession.send({ type: "text", text: "hello" });
		const steer = { id: "steer_live_1", role: "user", content: "also cover Venus", timestamp: 2 };
		steerSession.applyWireEvent({ type: "message_start", message: steer });
		steerSession.applyWireEvent({ type: "message_end", message: steer });
		const countAfterFirst = steerSession.getState().messages.length;
		steerSession.applyWireEvent({ type: "message_end", message: steer });
		assert.equal(steerSession.getState().messages.length, countAfterFirst);
	});
});
