import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { emit, subscribe } from "../src/core/events.ts";
import { eventsResponse } from "../src/server/events-stream.ts";

describe("server events", () => {
	it("reach every listener until it leaves", () => {
		const heard: unknown[] = [];
		const leave = subscribe((event) => heard.push(event));
		emit("turn-started", { chatId: "chat_a" });
		emit("activity-changed", {});
		leave();
		emit("chats-changed", {});
		assert.deepEqual(heard, [{ type: "turn-started", chatId: "chat_a" }, { type: "activity-changed" }]);
	});

	it("one failing or leaving listener does not cost the others the event", () => {
		const { error } = console;
		console.error = () => {};
		const heard: string[] = [];
		const leavers = [
			subscribe(() => {
				throw new Error("broken");
			}),
			subscribe(() => leavers[2]!()),
			subscribe(({ type }) => heard.push(type)),
		];
		emit("backup-changed", {});
		for (const leave of leavers) leave();
		console.error = error;
		assert.deepEqual(heard, ["backup-changed"]);
	});
});

describe("the event stream of one window", () => {
	const open = () => {
		const reader = eventsResponse().body!.getReader();
		return { reader, next: async () => new TextDecoder().decode((await reader.read()).value) };
	};

	it("opens at once, then sends each event as one frame", async () => {
		const window = open();
		assert.equal(await window.next(), ": connected\n\n");
		emit("reading-changed", { storyId: "ep-001" });
		emit("turn-settled", { chatId: "chat_x" });
		assert.equal(await window.next(), 'event: reading-changed\ndata: {"storyId":"ep-001"}\n\n');
		assert.equal(await window.next(), 'event: turn-settled\ndata: {"chatId":"chat_x"}\n\n');
		await window.reader.cancel();
	});

	it("closing one window leaves the other listening", async () => {
		const [closed, kept] = [open(), open()];
		await kept.next();
		await closed.reader.cancel();
		emit("chats-changed", {});
		assert.match(await kept.next(), /^event: chats-changed/);
		assert.equal((await closed.reader.read()).done, true);
		await kept.reader.cancel();
	});
});
