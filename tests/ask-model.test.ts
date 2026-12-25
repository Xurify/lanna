import assert from "node:assert/strict";
import { isDeepStrictEqual } from "node:util";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	createFauxCore,
	createModels,
	fauxAssistantMessage,
	fauxText,
	fauxToolCall,
	type SimpleStreamOptions,
} from "@earendil-works/pi-ai";
import { builtinProviders } from "@earendil-works/pi-ai/providers/all";
import { Type } from "typebox";
import { askModel } from "../src/agent/ask-model.ts";
import { defineTool } from "../src/agent/define-tool.ts";
import { APP_IDENTITY, piEngineForSpec, type PiEngine } from "../src/agent/models.ts";
import { createChatAgent } from "../src/agent/teacher-agent.ts";
import { AUTH_PROVIDER_KEYS } from "../src/core/auth-keys.ts";

const again = defineTool({ name: "again", description: "Go on.", parameters: Type.Object({}), run: () => "ok" });

function twoTurnEngine() {
	const faux = createFauxCore({});
	faux.setResponses([
		fauxAssistantMessage([fauxToolCall("again", {}, { id: "call" })], { stopReason: "toolUse" }),
		fauxAssistantMessage([fauxText("done")]),
	]);
	const requests: SimpleStreamOptions[] = [];
	const engine: PiEngine = {
		model: faux.getModel(),
		streamFn: (model, context, options) => {
			requests.push(options ?? {});
			return faux.streamSimple(model, context, options);
		},
	};
	return { engine, requests };
}

const question = { role: "researcher" as const, systemPrompt: "Be brief.", prompt: "Go." };

describe("asking a model once", () => {
	it("runs its tools, counts every turn's usage and returns the last text", async () => {
		const { engine, requests } = twoTurnEngine();
		const started: string[] = [];
		let usages = 0;
		const reply = await askModel({
			...question,
			engine,
			tools: [again],
			maxTurns: 4,
			onUsage: () => usages++,
			onToolStart: (name) => started.push(name),
		});
		assert.deepEqual([reply.text, reply.stopReason, usages, started], ["done", "stop", 2, ["again"]]);
		assert.deepEqual(
			reply.messages.map((message) => message.role),
			["user", "assistant", "toolResult", "assistant"],
		);
		assert.equal(new Set(requests.map((request) => request.sessionId)).size, 1);
		assert.ok(
			requests.every((request) => isDeepStrictEqual(request.identity, APP_IDENTITY) && request.apiKey === undefined),
		);
	});

	it("stops at its turn limit", async () => {
		const { engine, requests } = twoTurnEngine();
		await askModel({ ...question, engine, tools: [again], maxTurns: 1 });
		assert.equal(requests.length, 1);
	});

	it("throws the provider's error, and an AbortError when it is stopped", async () => {
		const failing = createFauxCore({});
		failing.setResponses([{ ...fauxAssistantMessage([]), stopReason: "error", errorMessage: "over quota" }]);
		const engine = { model: failing.getModel(), streamFn: failing.streamSimple };
		await assert.rejects(askModel({ ...question, engine, maxTurns: 1 }), /over quota/);
		const stop = new AbortController();
		const { engine: slow } = twoTurnEngine();
		const stopping = {
			...slow,
			streamFn: ((...input) => (stop.abort(), slow.streamFn(...input))) as PiEngine["streamFn"],
		};
		await assert.rejects(askModel({ ...question, engine: stopping, maxTurns: 1, abortSignal: stop.signal }), {
			name: "AbortError",
		});
	});
});

describe("the tutor's chat", () => {
	it("keeps one conversation id for the provider over every turn", async () => {
		const { engine, requests } = twoTurnEngine();
		await createChatAgent({}, { engine, chatId: "chat_1", tools: { again } }).prompt("Go.");
		assert.deepEqual(
			requests.map((request) => request.sessionId),
			["chat_1", "chat_1"],
		);
	});
});

describe("which key a request carries", () => {
	const environment = process.env;
	const network = globalThis.fetch;
	beforeEach(() => {
		process.env = { NODE_ENV: "test", HOME: "/nonexistent" };
		globalThis.fetch = async () => {
			throw new Error("no network in this test");
		};
	});
	afterEach(() => {
		process.env = environment;
		globalThis.fetch = network;
	});

	it("is its own provider's: a missing key fails instead of borrowing another", async () => {
		process.env.OPENROUTER_API_KEY = "another-providers-key";
		const sent: string[] = [];
		globalThis.fetch = async (input) => {
			sent.push(String(input));
			throw new Error("reached the network");
		};
		const engine = piEngineForSpec({ provider: "anthropic", id: "claude-haiku-4-5", thinkingLevel: "off" });
		await assert.rejects(askModel({ ...question, engine, maxTurns: 1 }));
		assert.deepEqual(sent, []);
	});

	it("is read from the environment name Settings writes, for every provider it lists", async () => {
		for (const { id, envVar } of AUTH_PROVIDER_KEYS) {
			const authContext = {
				env: async (name: string) => (name === envVar ? `key-for-${id}` : undefined),
				fileExists: async () => false,
			};
			const models = createModels({ authContext });
			for (const provider of builtinProviders()) models.setProvider(provider);
			assert.equal((await models.getAuth(id))?.auth.apiKey, `key-for-${id}`, id);
		}
	});
});
