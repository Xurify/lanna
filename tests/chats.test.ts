import "./helpers/scratch-home.ts";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { POST } from "../app/api/chats/route.ts";
import { DELETE, GET, PUT } from "../app/api/chats/[id]/route.ts";
import { POST as restore } from "../app/api/chats/[id]/restore/route.ts";
import { PATHS } from "../config.ts";
import type { ModelsSettings } from "../src/core/settings.ts";
import { subscribe } from "../src/core/events.ts";
import { persistTurn } from "../src/server/turn/persist.ts";
import { beginTurn, endTurn } from "../src/server/turn/registry.ts";
import { chatStore } from "../src/store/chats.ts";
import { writeSettings } from "../src/store/settings.ts";
import { asked, replied } from "./helpers/chat-record.ts";

const fileOf = (id: string) => path.join(PATHS.chats, `${id}.json`);
const onDisk = (id: string) => JSON.parse(fs.readFileSync(fileOf(id), "utf8"));
const at = (id: string) => ({ params: Promise.resolve({ id }) });
const listed = (id: string) => chatStore.list().find((summary) => summary.id === id);

function send(method: string, body?: unknown): Request {
	return new Request("http://lanna.test/api/chats", {
		method,
		headers: { "content-type": "application/json" },
		...(body !== undefined && { body: JSON.stringify(body) }),
	});
}

function announcements(work: () => void): number {
	let count = 0;
	const stop = subscribe(({ type }) => {
		if (type === "chats-changed") count++;
	});
	work();
	stop();
	return count;
}

async function startedWith(models: ModelsSettings, body: object) {
	writeSettings({ version: 1, models });
	const { id } = (await (await POST(send("POST", body))).json()) as { id: string };
	return chatStore.get(id)!;
}

describe("the chat store", () => {
	it("announces what the sidebar shows, and stays quiet about the rest", () => {
		let id = "";
		assert.equal(
			announcements(() => (id = chatStore.create("Ten or tento").id)),
			1,
		);
		assert.equal(
			announcements(() => {
				chatStore.saveMessages(id, [asked("Ten muž?")]);
				chatStore.addTurn(id, { id: "turn", messageId: "m", at: "", model: "", steps: [] });
				chatStore.markTutorCounted(id);
			}),
			0,
		);
		assert.equal(
			announcements(() => {
				chatStore.rename(id, "Demonstratives");
				chatStore.archive(id, true);
				chatStore.trash(id);
			}),
			3,
		);
		assert.equal(
			announcements(() => chatStore.trash("chat_never")),
			0,
		);
	});

	it("archives without moving the chat in the list", () => {
		const { id, updatedAt } = chatStore.create("Aspect");
		chatStore.archive(id, true);
		assert.deepEqual([listed(id)?.archived, listed(id)?.updatedAt], [true, updatedAt]);
		chatStore.archive(id, false);
		assert.equal(listed(id)?.archived, false);
		assert.equal("archivedAt" in onDisk(id), false);
	});

	it("counts one model reply once", () => {
		const { id } = chatStore.create("Motion verbs");
		const turn = { id: "turn_1", messageId: "m", at: "", model: "", steps: [] };
		chatStore.addTurn(id, turn);
		chatStore.addTurn(id, turn);
		assert.equal(chatStore.get(id)?.turns?.length, 1);
	});

	it("reads an unstamped old chat and leaves one from a newer Lanna untouched", () => {
		const saved = { title: "Old", createdAt: "2026-01-01", updatedAt: "2026-01-01", messages: [] };
		fs.mkdirSync(PATHS.chats, { recursive: true });
		fs.writeFileSync(fileOf("chat_old"), JSON.stringify({ id: "chat_old", ...saved }));
		chatStore.rename("chat_old", "Older");
		assert.equal(onDisk("chat_old").version, 1);

		const newer = JSON.stringify({ id: "chat_newer", ...saved, version: 99 });
		fs.writeFileSync(fileOf("chat_newer"), newer);
		assert.equal(chatStore.get("chat_newer"), null);
		assert.equal(listed("chat_newer"), undefined);
		assert.equal(fs.readFileSync(fileOf("chat_newer"), "utf8"), newer);
	});
});

describe("saving a reply", () => {
	it("adds only the turn's own messages and gives each an id", () => {
		const { id } = chatStore.create("Numbers");
		const question = asked("Dva alebo dve?", "question");
		chatStore.saveMessages(id, [question]);
		const reply = replied("Dve ženy.", { id: "" });
		const [saved] = persistTurn(chatStore, id, 1, [question, reply] as never, false);
		assert.match(saved!.id, /^msg_/);
		assert.deepEqual(
			chatStore.get(id)!.messages.map((message) => message.id),
			["question", saved!.id],
		);
	});

	it("says so when the chat is gone", () => {
		assert.throws(() => persistTurn(chatStore, "chat_gone", 0, [], false), /The reply could not be saved/);
	});
});

describe("a new chat's model", () => {
	const strong = { model: { provider: "openrouter", id: "z-ai/glm-5.3-flash" }, thinkingLevel: "low" } as const;
	const cheap = { model: { provider: "openai", id: "gpt-6-luna" } };

	it("is copied from the strong slot and stays when the slot changes", async () => {
		const first = await startedWith({ strong, cheap }, { title: "Teach me the genitive" });
		const second = await startedWith({ strong: cheap }, { title: "Teach me the dative" });
		assert.deepEqual(chatStore.get(first.id)?.settings, strong);
		assert.deepEqual(second.settings, cheap);
	});

	it("comes from the cheap slot for a drill or a tutor unit", async () => {
		const drill = await startedWith({ strong, cheap }, { title: "Drill", kind: "practice" });
		const unit = await startedWith({ strong, cheap }, { title: "Tutor", tutorUnit: "aspect" });
		assert.deepEqual([drill.settings, unit.settings, unit.tutorUnit], [cheap, cheap, "aspect"]);
	});

	it("is left open when no model is set", async () => {
		assert.equal((await startedWith({}, { title: "Hello" })).settings, undefined);
	});
});

describe("the chat routes", () => {
	it("renames, archives and refuses a change that is none of these", async () => {
		const { id } = chatStore.create("Draft");
		const put = async (change: unknown) => {
			const response = await PUT(send("PUT", change), at(id));
			return [response.status, await response.json()];
		};
		assert.deepEqual(await put({ title: "  Cases  " }), [200, { title: "Cases" }]);
		assert.deepEqual(await put({ archived: true }), [200, { archived: true }]);
		assert.equal((await put({ title: " " }))[0], 400);
		assert.equal((await PUT(send("PUT", { title: "x" }), at("chat_gone"))).status, 404);
	});

	it("deletes to the trash, restores, and waits for a running reply", async () => {
		const { id } = chatStore.create("Regret");
		beginTurn(id);
		assert.equal((await DELETE(send("DELETE"), at(id))).status, 409);
		endTurn(id);
		assert.equal((await DELETE(send("DELETE"), at(id))).status, 200);
		assert.equal((await GET(send("GET", undefined), at(id))).status, 404);
		assert.equal((await restore(send("POST"), at(id))).status, 200);
		assert.equal(chatStore.get(id)?.title, "Regret");
		assert.equal((await restore(send("POST"), at("chat_gone"))).status, 404);
	});
});
