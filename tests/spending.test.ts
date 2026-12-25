import "./helpers/scratch-home.ts";
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { piModels } from "../src/agent/models.ts";
import type { CallUsage } from "../src/core/contracts/chat.ts";
import { subscriptionLabel } from "../src/core/prices.ts";
import { callCost, chatCost, pastJobCost, turnCost } from "../src/server/pricing.ts";
import { chatStore } from "../src/store/chats.ts";

const HAIKU = "anthropic:claude-haiku-5-5";
const SOME = 1_000;
const PER_TOKEN = 1 / 1_000_000;
const tokens = (inputTokens: number, outputTokens = 0, extra: Partial<CallUsage> = {}): CallUsage => ({
	inputTokens,
	outputTokens,
	cacheReadTokens: 0,
	cacheWriteTokens: 0,
	reasoningTokens: 0,
	...extra,
});
const close = (actual: number | null, expected: number) =>
	assert.ok(actual !== null && Math.abs(actual - expected) < 1e-9, `${actual} is not ${expected}`);
const perThousand = (rate: number) => rate * SOME * PER_TOKEN;
const rates = () => piModels().getModel("anthropic", "claude-haiku-5-5")!.cost;
const nameOf = (model: { provider: string; id: string }) => `${model.provider}:${model.id}`;

describe("what one call costs", () => {
	it("charges fresh input, output, cache reads and both kinds of cache writes at their own rates", () => {
		const { input, output, cacheRead, cacheWrite } = rates();
		close(callCost(tokens(SOME), HAIKU), perThousand(input));
		close(callCost(tokens(0, SOME), HAIKU), perThousand(output));
		close(callCost(tokens(0, 0, { cacheReadTokens: SOME }), HAIKU), perThousand(cacheRead));
		close(callCost(tokens(0, 0, { cacheWriteTokens: SOME, cacheWrite1hTokens: 0 }), HAIKU), perThousand(cacheWrite));
		close(callCost(tokens(0, 0, { cacheWriteTokens: SOME, cacheWrite1hTokens: SOME }), HAIKU), perThousand(2 * input));
	});

	it("says it does not know, and never says free, when something is missing", () => {
		const unknown: [Partial<CallUsage>, string][] = [
			[tokens(10, 10), "openrouter:not-a-model"],
			[tokens(10, 10), "claude-haiku-5-5"],
			[{ inputTokens: 10 }, HAIKU],
			[tokens(-1, 10), HAIKU],
			[tokens(10, Number.NaN), HAIKU],
			[tokens(1, 1, { cacheWriteTokens: 5, cacheWrite1hTokens: 9 }), HAIKU],
			[tokens(1, 1, { cacheWriteTokens: 5 }), HAIKU],
		];
		for (const [usage, model] of unknown) assert.equal(callCost(usage, model), null, JSON.stringify([usage, model]));
	});

	it("prices every model in the catalog, on both sides of a price step", () => {
		for (const model of piModels().getModels()) {
			const name = nameOf(model);
			if (subscriptionLabel(name)) continue;
			const steps = (model.cost.tiers ?? []).map((tier) => tier.inputTokensAbove);
			for (const size of [1_000, ...steps.flatMap((step) => [step, step + 1])]) {
				assert.ok(callCost(tokens(size, 10), name)! >= 0, `${name} at ${size}`);
			}
		}
	});
});

describe("a plan the learner already pays for", () => {
	it("has a name and no price", () => {
		assert.ok(subscriptionLabel("chatgpt:gpt-5"));
		assert.equal(callCost(tokens(10, 10), "chatgpt:gpt-5"), null);
		assert.equal(subscriptionLabel(HAIKU), undefined);
		assert.equal(subscriptionLabel(undefined), undefined);
	});
});

describe("what a chat costs", () => {
	const known = { model: HAIKU, steps: [tokens(SOME), tokens(SOME)] };
	const unknown = { model: "openrouter:not-a-model", steps: [tokens(5)] };

	it("adds the calls of a turn, and gives up on a turn it can only price in part", () => {
		close(turnCost(known), perThousand(2 * rates().input));
		assert.equal(turnCost({ model: HAIKU, steps: [tokens(5), { inputTokens: 5 } as CallUsage] }), null);
		assert.equal(turnCost({ model: HAIKU, steps: [] }), null);
	});

	it("adds the turns it can price", () => {
		close(chatCost([known, unknown, known]), perThousand(4 * rates().input));
		assert.equal(chatCost([unknown]), null);
		assert.equal(chatCost([]), 0);
	});

	it("prices an old research job from its total, and never when the total hides a price step", () => {
		const priced = piModels()
			.getModels()
			.filter((model) => model.cost.input > 0 && !subscriptionLabel(nameOf(model)));
		const flat = priced.find((model) => !model.cost.tiers?.length)!;
		const stepped = priced.find((model) => model.cost.tiers?.length)!;
		const total = { model: nameOf(flat), steps: 3, ...tokens(SOME) };
		close(pastJobCost(total), perThousand(flat.cost.input));
		assert.equal(pastJobCost({ ...total, model: nameOf(stepped) }), null);
		const single = { ...total, model: nameOf(stepped), steps: 1, calls: [tokens(SOME)] };
		close(pastJobCost(single), perThousand(stepped.cost.input));
		assert.equal(pastJobCost(undefined), null);
	});
});

describe("the record of what was spent", () => {
	it("counts a turn once, survives the next message, and stays out of the chat list", () => {
		const { id } = chatStore.createChat("Counted");
		const turn = { id: "turn-1", messageId: "m1", at: "2026-12-25T10:00:00.000Z", model: HAIKU, steps: [tokens(5, 5)] };
		chatStore.appendTurnUsage(id, turn);
		chatStore.appendTurnUsage(id, turn);
		chatStore.saveMessages(id, []);
		assert.deepEqual(chatStore.getChat(id)!.turns, [turn]);
		assert.ok(!("turns" in chatStore.listChats().find((chat) => chat.id === id)!));
	});
});
