import { calculateCost, type Usage } from "@earendil-works/pi-ai";
import { piModels } from "../agent/models.ts";
import type { CallUsage, PastJobUsage, TurnUsage } from "../core/contracts.ts";
import { isSubscriptionModel } from "../core/prices.ts";

type PricedModel = NonNullable<ReturnType<ReturnType<typeof piModels>["getModel"]>>;
type Turn = Pick<TurnUsage, "model" | "steps">;

const FREE = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 };

function pricedModel(qualifiedModel: string): PricedModel | undefined {
	const [, provider, id] = /^([^:]+):(.+)$/s.exec(qualifiedModel) ?? [];
	if (!provider || !id || isSubscriptionModel(qualifiedModel)) return undefined;
	return piModels().getModel(provider, id);
}

function isTokenCount(value: number | undefined): value is number {
	return value !== undefined && Number.isFinite(value) && value >= 0;
}

function hourlyCacheCostsTheSame(model: PricedModel): boolean {
	return [model.cost, ...(model.cost.tiers ?? [])].every((rate) => rate.cacheWrite === 2 * rate.input);
}

export function callCost(call: Partial<CallUsage>, qualifiedModel: string): number | null {
	const model = pricedModel(qualifiedModel);
	const {
		inputTokens: input,
		outputTokens: output,
		cacheReadTokens: cacheRead = 0,
		cacheWriteTokens: cacheWrite = 0,
	} = call;
	if (!model || !isTokenCount(input) || !isTokenCount(output)) return null;
	if (!isTokenCount(cacheRead) || !isTokenCount(cacheWrite)) return null;
	const splitUnknown = cacheWrite > 0 && call.cacheWrite1hTokens === undefined;
	if (splitUnknown && !hourlyCacheCostsTheSame(model)) return null;
	const cacheWrite1h = call.cacheWrite1hTokens ?? 0;
	if (!isTokenCount(cacheWrite1h) || cacheWrite1h > cacheWrite) return null;
	const totalTokens = input + output + cacheRead + cacheWrite;
	const usage: Usage = { input, output, cacheRead, cacheWrite, cacheWrite1h, totalTokens, cost: { ...FREE } };
	const dollars = calculateCost(model, usage).total;
	return isTokenCount(dollars) ? dollars : null;
}

export function turnCost(turn: Turn): number | null {
	if (!turn.steps?.length) return null;
	const costs = turn.steps.map((step) => callCost(step, turn.model));
	return costs.includes(null) ? null : costs.reduce<number>((sum, cost) => sum + cost!, 0);
}

export function chatCost(turns: readonly Turn[]): number | null {
	const known = turns.map(turnCost).filter((cost) => cost !== null);
	if (turns.length > 0 && known.length === 0) return null;
	return known.reduce((sum, cost) => sum + cost, 0);
}

export function pastJobCost(usage: PastJobUsage | undefined): number | null {
	if (!usage || usage.steps < 1) return null;
	if (usage.calls?.length === usage.steps) return turnCost({ model: usage.model, steps: usage.calls });
	const priceDependsOnCallSize = usage.steps > 1 && pricedModel(usage.model)?.cost.tiers?.length;
	return priceDependsOnCallSize ? null : callCost(usage, usage.model);
}
