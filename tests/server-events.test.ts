import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ServerChannel } from "../components/server-events/channel.ts";
import { connectWhileVisible, repeatWhileVisible } from "../components/server-events/while-visible.ts";

class FakePage extends EventTarget {
	visibilityState: DocumentVisibilityState = "visible";
	become(state: DocumentVisibilityState) {
		this.visibilityState = state;
		this.dispatchEvent(new Event("visibilitychange"));
	}
}

const pause = (milliseconds: number) => new Promise((resolve) => setTimeout(resolve, milliseconds));

function connection(hiddenForMs: number) {
	const page = new FakePage();
	const view = new EventTarget();
	const log: string[] = [];
	const connect = () => {
		log.push("open");
		return () => void log.push("close");
	};
	return { page, view, log, stop: connectWhileVisible(connect, { page, view, hiddenForMs }) };
}

describe("ServerChannel", () => {
	it("hands an event to its own listeners until they leave, and a failing one stops nobody", () => {
		const channel = new ServerChannel();
		const heard: string[] = [];
		channel.on("turn-started", () => {
			throw new Error("broken listener");
		});
		const leave = channel.on("turn-started", ({ chatId }) => heard.push(chatId));
		channel.receive("turn-settled", '{"chatId":"chat_other"}');
		channel.receive("turn-started", '{"chatId":"chat_one"}');
		channel.receive("turn-started", "{half a frame");
		leave();
		channel.receive("turn-started", '{"chatId":"chat_two"}');
		assert.deepEqual(heard, ["chat_one"]);
	});

	it("tells its listeners each time the stream opens, so a reconnect reloads", () => {
		const channel = new ServerChannel();
		let opens = 0;
		channel.onOpen(() => opens++);
		channel.opened();
		channel.opened();
		assert.equal(opens, 2);
	});
});

describe("connectWhileVisible", () => {
	it("closes a page that stays hidden and opens again when it returns", async () => {
		const { page, view, log, stop } = connection(5);
		page.become("hidden");
		await pause(20);
		assert.deepEqual(log, ["open", "close"]);
		page.become("visible");
		view.dispatchEvent(new Event("pagehide"));
		view.dispatchEvent(new Event("pageshow"));
		stop();
		assert.deepEqual(log, ["open", "close", "open", "close", "open", "close"]);
	});

	it("keeps the stream through a quick look at another tab", async () => {
		const { page, log, stop } = connection(40);
		page.become("hidden");
		page.become("visible");
		await pause(60);
		assert.deepEqual(log, ["open"]);
		stop();
	});
});

describe("repeatWhileVisible", () => {
	it("runs on its interval, rests while hidden and stops for good", async () => {
		const page = new FakePage();
		let runs = 0;
		const stop = repeatWhileVisible(() => runs++, 10, page);
		await pause(50);
		assert.ok(runs >= 2, `ran ${runs} times`);
		page.become("hidden");
		const whenHidden = runs;
		await pause(40);
		assert.equal(runs, whenHidden);
		page.become("visible");
		stop();
		await pause(30);
		assert.equal(runs, whenHidden);
	});
});
