import "./helpers/scratch-home.ts";
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { fauxAssistantMessage, fauxText, fauxToolCall, type FauxResponseStep } from "@earendil-works/pi-ai";
import { GET as readChat } from "../app/api/chats/[id]/route.ts";
import { GET as watchTurn } from "../app/api/chats/[id]/stream/route.ts";
import { SessionModel } from "../components/session-core.ts";
import { createChatAgent } from "../src/agent/teacher-agent.ts";
import { projectView } from "../src/core/view.ts";
import { isTurnRunning } from "../src/server/turn/liveness.ts";
import { abortTurn, runningTurn } from "../src/server/turn/registry.ts";
import { handleChatRequest } from "../src/server/turn/request.ts";
import { chatStore } from "../src/store/chats.ts";
import { patchEnv } from "./helpers/globals.ts";
import { scriptedTutor, type ScriptedTutor } from "./helpers/scripted-tutor.ts";

const POSE = { answer: "táto kniha", focus: "feminine this" };
const asksTheQuestion = (id = "call_0") =>
	fauxAssistantMessage([fauxText('How do you say "this book"?'), fauxToolCall("pose", POSE, { id })], {
		stopReason: "toolUse",
	});

let restoreKey = () => {};
beforeEach(() => {
	restoreKey = patchEnv({ OPENROUTER_API_KEY: "a-key-for-tests" });
});
afterEach(() => restoreKey());

function newChat(
	model: { provider: string; id: string } | null = { provider: "openrouter", id: "z-ai/glm-5.3-flash" },
) {
	const chat = chatStore.createChat("Demonstratives");
	if (model) chatStore.saveSettings(chat.id, { model });
	return chat.id;
}

function post(chatId: unknown, input: unknown, tutor?: ScriptedTutor): Promise<Response> {
	const request = new Request("http://lanna.test/api/chat", {
		method: "POST",
		body: JSON.stringify({ chatId, input }),
	});
	return handleChatRequest(request, ({ messages }) => {
		assert.ok(tutor, "no tutor should have been called");
		return createChatAgent({}, { engine: tutor.engine, messages });
	});
}

const write = (text: string) => ({ type: "text", text });
const params = (id: string) => ({ params: Promise.resolve({ id }) });
const messagesOf = (chatId: string) => chatStore.getChat(chatId)!.messages;
const rolesOf = (chatId: string) => messagesOf(chatId).map((message) => message.role);

async function watch(chatId: string): Promise<{ raw: string; events: Record<string, any>[] }> {
	const raw = await (await watchTurn(new Request("http://lanna.test/stream"), params(chatId))).text();
	const events = [...raw.matchAll(/^data: (\{.*\})$/gm)].map(([, event]) => JSON.parse(event!));
	return { raw, events };
}

async function take(chatId: string, text: string, tutor: ScriptedTutor) {
	const accepted = await post(chatId, write(text), tutor);
	assert.equal(accepted.status, 200, await accepted.clone().text());
	return watch(chatId);
}

function heldReply(text: string) {
	let release = () => {};
	const held = new Promise<void>((resolve) => (release = resolve));
	const reply: FauxResponseStep = async () => {
		await held;
		return fauxAssistantMessage([fauxText(text)]);
	};
	return { tutor: scriptedTutor(reply), release };
}

describe("what starts a turn", () => {
	it("needs a chat that exists", async () => {
		for (const chatId of ["chat_unknown", "", null, 7]) assert.equal((await post(chatId, write("Ahoj"))).status, 404);
	});

	it("refuses a message it cannot read, and leaves the chat open for the next one", async () => {
		const chatId = newChat();
		for (const input of [null, {}, write("  "), { type: "text", text: 3 }, { type: "steer", text: "Ahoj" }]) {
			assert.equal((await post(chatId, input)).status, 400, JSON.stringify(input));
		}
		const broken = new Request("http://lanna.test/api/chat", { method: "POST", body: "{" });
		assert.equal((await handleChatRequest(broken)).status, 400);
		assert.equal(isTurnRunning(chatId), false);
		await take(chatId, "Ahoj", scriptedTutor(fauxAssistantMessage([fauxText("Ahoj!")])));
		assert.deepEqual(rolesOf(chatId), ["user", "assistant"]);
	});

	it("says which model slot is missing and saves nothing", async () => {
		const chatId = newChat(null);
		const refused = await post(chatId, write("Ahoj"));
		assert.equal(refused.status, 503);
		const { code, missing } = (await refused.json()) as { code: string; missing: string[] };
		assert.deepEqual([code, missing], ["models_not_configured", ["strong"]]);
		assert.deepEqual(messagesOf(chatId), []);
	});

	it("says whose key is missing and saves nothing", async () => {
		const chatId = newChat({ provider: "together", id: "any-model" });
		const refused = await post(chatId, write("Ahoj"));
		assert.equal(refused.status, 503);
		const body = (await refused.json()) as Record<string, unknown>;
		assert.deepEqual([body.code, body.provider], ["provider_key_missing", "together"]);
		assert.equal(isTurnRunning(chatId), false);
		assert.deepEqual(messagesOf(chatId), []);
	});

	it("takes one turn at a time", async () => {
		const chatId = newChat();
		const { tutor, release } = heldReply("Hotovo.");
		assert.equal((await post(chatId, write("First"), tutor)).status, 200);
		assert.equal((await post(chatId, write("Second"))).status, 409);
		const watching = watch(chatId);
		release();
		await watching;
		assert.deepEqual(rolesOf(chatId), ["user", "assistant"]);
	});
});

describe("watching a turn", () => {
	it("shows the reply to every view, including one that opens halfway", async () => {
		const chatId = newChat();
		const { tutor, release } = heldReply("Táto kniha.");
		await post(chatId, write("This book?"), tutor);
		const views = [watch(chatId), watch(chatId)];
		release();
		for (const view of await Promise.all(views)) {
			assert.match(view.raw, /Táto kniha\./);
			assert.ok(view.raw.endsWith("data: [DONE]\n\n"));
		}
	});

	it("finishes and saves the reply when nobody is watching any more", async () => {
		const chatId = newChat();
		const { tutor, release } = heldReply("Saved anyway.");
		await post(chatId, write("Go on"), tutor);
		const turn = runningTurn(chatId)!;
		await turn.subscribe().cancel();
		const settled = watch(chatId);
		release();
		await settled;
		assert.match(JSON.stringify(messagesOf(chatId)), /Saved anyway\./);
	});

	it("sends a burst of text as one update with everything in it", async () => {
		const long = "vysvetlenie ".repeat(60);
		const { events, raw } = await take(newChat(), "Explain", scriptedTutor(fauxAssistantMessage([fauxText(long)])));
		const updates = events.filter((event) => event.type === "message_update");
		assert.equal(updates.length, 1);
		assert.ok(JSON.stringify(updates[0]!.message.content).includes(long));
		assert.ok(!raw.includes("assistantMessageEvent"));
	});

	it("tells a view that arrives late that there is nothing left to watch", async () => {
		assert.equal((await watch(newChat())).raw, 'data: {"type":"turn-settled"}\n\ndata: [DONE]\n\n');
	});

	it("keeps two chats apart", async () => {
		const turns = await Promise.all(
			["Prvý.", "Druhý."].map(async (text) => {
				const chatId = newChat();
				const { tutor, release } = heldReply(text);
				await post(chatId, write("Go"), tutor);
				return { chatId, text, release, view: watch(chatId) };
			}),
		);
		for (const turn of turns.toReversed()) turn.release();
		for (const { chatId, text, view } of turns) {
			assert.ok((await view).raw.includes(text));
			assert.equal(messagesOf(chatId).length, 2);
		}
	});
});

describe("stopping a turn", () => {
	it("keeps what was written and frees the chat", async () => {
		const chatId = newChat();
		let started = () => {};
		const writing = new Promise<void>((resolve) => (started = resolve));
		const untilStopped: FauxResponseStep = (_context, options) =>
			new Promise((resolve) => {
				options?.signal?.addEventListener("abort", () => resolve(fauxAssistantMessage("Half an answer")));
				started();
			});
		await post(chatId, write("Explain everything"), scriptedTutor(untilStopped));
		const watching = watch(chatId);
		await writing;
		assert.deepEqual(abortTurn(chatId), { ok: true });
		assert.ok((await watching).raw.endsWith("data: [DONE]\n\n"));
		assert.equal(isTurnRunning(chatId), false);
		assert.deepEqual(rolesOf(chatId), ["user", "assistant"]);
		assert.deepEqual(abortTurn(chatId), { ok: false, reason: "not_running" });
	});
});

describe("saving a turn", () => {
	it("gives the tutor the whole chat on the next turn", async () => {
		const chatId = newChat();
		const tutor = scriptedTutor(asksTheQuestion(), fauxAssistantMessage([fauxText("Áno.")]));
		await take(chatId, "Test me", tutor);
		await take(chatId, "táto kniha", tutor);
		assert.match(JSON.stringify(tutor.heard[1]), /Test me.*this book.*táto kniha/);
	});

	it("keeps calls apart when a provider reuses the same call id", async () => {
		const chatId = newChat();
		const tutor = scriptedTutor(asksTheQuestion(), asksTheQuestion());
		await take(chatId, "First", tutor);
		await take(chatId, "Second", tutor);
		const poses = projectView(messagesOf(chatId))
			.flatMap((message) => message.parts)
			.filter((part) => part.type === "tool-pose");
		assert.equal(new Set(poses.map((pose) => pose.toolCallId)).size, 2);
		assert.deepEqual(
			poses.map((pose) => pose.state),
			["output-available", "output-available"],
		);
	});

	it("does not start the tutor when the learner's message cannot be saved", async (context) => {
		const chatId = newChat();
		context.mock.method(chatStore, "saveMessages", () => {
			throw new Error("disk full");
		});
		context.mock.method(console, "error", () => {});
		const refused = await post(chatId, write("Ahoj"));
		assert.equal(refused.status, 500);
		assert.equal(await refused.text(), "Your input could not be saved. Please try again.");
		assert.equal(isTurnRunning(chatId), false);
	});

	it("tells every view when the reply cannot be saved, and does not ask again by itself", async (context) => {
		const chatId = newChat();
		const save = chatStore.saveMessages;
		let saves = 0;
		context.mock.method(chatStore, "saveMessages", (id: string, messages: Parameters<typeof save>[1]) => {
			if (++saves === 2) throw new Error("disk full");
			return save(id, messages);
		});
		context.mock.method(console, "error", () => {});
		const failure = "The reply could not be saved.";
		const live = await take(chatId, "Ahoj", scriptedTutor(fauxAssistantMessage([fauxText("Ahoj!")])));
		const late = await watch(chatId);
		for (const { events } of [live, late]) {
			assert.equal(events.find((event) => event.type === "error")?.errorText, failure);
		}
		assert.deepEqual(rolesOf(chatId), ["user"]);

		const saved = (await (await readChat(new Request("http://lanna.test"), params(chatId))).json()) as any;
		const page = new SessionModel({
			chatId,
			initialMessages: [],
			fetch: () => assert.fail("the page asked the tutor again"),
		});
		page.setMessages(saved.messages, saved.turnError);
		await page.continueIfOwed(saved.messages);
		assert.equal(page.getState().error?.message, failure);
	});
});

describe("a chat's own record", () => {
	it("lists it, keeps its model, and renames it without moving it up the list", () => {
		const chatId = newChat();
		const { updatedAt } = chatStore.getChat(chatId)!;
		chatStore.renameChat(chatId, "This and that");
		const listed = chatStore.listChats().find((chat) => chat.id === chatId)!;
		assert.deepEqual([listed.title, listed.updatedAt], ["This and that", updatedAt]);
		assert.equal(chatStore.getChat(chatId)!.settings?.model?.provider, "openrouter");
	});
});
