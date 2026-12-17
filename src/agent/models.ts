import {
	clampThinkingLevel,
	createAssistantMessageEventStream,
	createModels,
	getSupportedThinkingLevels,
	type Api,
	type AssistantMessage,
	type Model,
	type Models,
	type StreamFunction,
} from "@earendil-works/pi-ai";
import { builtinProviders } from "@earendil-works/pi-ai/providers/all";
import type { ThinkingLevel } from "@earendil-works/pi-agent-core";
import { type ModelRole } from "../../config.ts";
import { DEFAULT_THINKING_ORDER } from "../core/settings.ts";
import packageMetadata from "../../package.json" with { type: "json" };
import { subscriptionProviders } from "./subscriptions.ts";
import {
	getSubscriptionCredentials,
	onSubscriptionCredentialsChange,
	setModelNameLookup,
} from "./subscription-credentials-registry.ts";

export const APP_IDENTITY = Object.freeze({
	userAgent: Object.freeze({ custom: `lanna/${packageMetadata.version}` }),
	attribution: Object.freeze({ name: packageMetadata.name, url: packageMetadata.homepage }),
});

export interface PiEngine {
	model: Model<Api>;
	streamFn: StreamFunction;
	level?: ThinkingLevel;
}

export type { ThinkingLevel };

let collection: ReturnType<typeof createModels> | undefined;

onSubscriptionCredentialsChange(() => {
	collection = undefined;
});

setModelNameLookup((provider, id) => piModels().getModel(provider, id)?.name);

export function piModels() {
	if (!collection) {
		const credentials = getSubscriptionCredentials();
		collection = createModels({
			identity: APP_IDENTITY,
			...(credentials ? { credentials } : {}),
		});
		for (const provider of builtinProviders()) collection.setProvider(provider);
		for (const provider of subscriptionProviders()) collection.setProvider(provider);
	}
	return collection;
}
interface ResolvedModelSpec {
	provider: string;
	id: string;
	thinkingLevel?: ThinkingLevel;
}

function defaultThinkingLevel(model: Model<Api>): ThinkingLevel {
	const supported = getSupportedThinkingLevels(model);
	for (const level of DEFAULT_THINKING_ORDER) {
		if (supported.includes(level)) return level;
	}
	return supported[0] ?? "off";
}

export function piEngineForSpec(spec: ResolvedModelSpec): PiEngine {
	const models: Models = piModels();
	const model = models.getModel(spec.provider, spec.id);
	if (!model) {
		throw new Error(`${spec.provider} catalog has no model ${spec.id}`);
	}
	// pi clamps a set thinking level to the nearest level the model supports.
	const level = spec.thinkingLevel ? clampThinkingLevel(model, spec.thinkingLevel) : defaultThinkingLevel(model);
	return {
		model,
		level,
		streamFn: (requestModel, context, options) =>
			models.streamSimple(requestModel, context, { ...options, reasoning: level === "off" ? undefined : level }),
	};
}

export function withThinkingLevel(engine: PiEngine, targetLevel: ThinkingLevel): PiEngine {
	const models: Models = piModels();
	const catalogModel = models.getModel(engine.model.provider, engine.model.id);
	if (!catalogModel) return engine;
	const level = targetLevel === "off" ? "off" : clampThinkingLevel(catalogModel, targetLevel);
	if (level === engine.level) return engine;
	return {
		model: catalogModel,
		level,
		streamFn: (requestModel, context, options) =>
			models.streamSimple(requestModel, context, { ...options, reasoning: level === "off" ? undefined : level }),
	};
}

const THINKING_RANK: readonly ThinkingLevel[] = ["off", "minimal", "low", "medium", "high", "xhigh", "max"];

export function upgradeThinkingLevel(engine: PiEngine, minimumLevel: ThinkingLevel): PiEngine {
	const currentRank = THINKING_RANK.indexOf(engine.level ?? "off");
	const minimumRank = THINKING_RANK.indexOf(minimumLevel);
	if (currentRank >= minimumRank) return engine;
	return withThinkingLevel(engine, minimumLevel);
}

export function capThinkingLevel(engine: PiEngine, maximumLevel: ThinkingLevel): PiEngine {
	const currentRank = THINKING_RANK.indexOf(engine.level ?? "off");
	const maximumRank = THINKING_RANK.indexOf(maximumLevel);
	if (currentRank <= maximumRank) return engine;
	return withThinkingLevel(engine, maximumLevel);
}

const ZERO_USAGE: AssistantMessage["usage"] = {
	input: 0,
	output: 0,
	cacheRead: 0,
	cacheWrite: 0,
	totalTokens: 0,
	cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
};

export function verbatimEngine(text: string, baseModel: Model<Api>): PiEngine {
	const streamFn: StreamFunction = () => {
		const stream = createAssistantMessageEventStream();
		const timestamp = Date.now();
		const partial: AssistantMessage = {
			role: "assistant",
			content: [{ type: "text", text: "" }],
			api: baseModel.api,
			provider: baseModel.provider,
			model: baseModel.id,
			usage: ZERO_USAGE,
			stopReason: "stop",
			timestamp,
		};
		const finalMessage: AssistantMessage = {
			...partial,
			content: [{ type: "text", text }],
		};
		// pi-agent-core starts streaming before a subscriber attaches, so delivery is deferred one microtask.
		queueMicrotask(() => {
			stream.push({ type: "start", partial });
			stream.push({ type: "text_start", contentIndex: 0, partial });
			stream.push({ type: "text_delta", contentIndex: 0, delta: text, partial: finalMessage });
			stream.push({ type: "text_end", contentIndex: 0, content: text, partial: finalMessage });
			stream.push({ type: "done", reason: "stop", message: finalMessage });
			stream.end(finalMessage);
		});
		return stream;
	};
	return { model: baseModel, level: "off", streamFn };
}

export function piEngineFor(role: ModelRole): PiEngine {
	throw new Error(`no configured model for role "${role}" — set your model slots (settings → models)`);
}
