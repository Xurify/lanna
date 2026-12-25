import {
	clampThinkingLevel,
	createAssistantMessageEventStream,
	createModels,
	getSupportedThinkingLevels,
	type Api,
	type AssistantMessage,
	type Model,
	type StreamFunction,
} from "@earendil-works/pi-ai";
import { builtinProviders } from "@earendil-works/pi-ai/providers/all";
import type { ThinkingLevel } from "@earendil-works/pi-agent-core";
import packageMetadata from "../../package.json" with { type: "json" };
import { defaultThinkingLevel, THINKING_LEVELS } from "../core/settings.ts";
import {
	getSubscriptionCredentials,
	onSubscriptionCredentialsChange,
	setModelNameLookup,
} from "./subscription-credentials-registry.ts";
import { subscriptionProviders } from "./subscriptions.ts";

export const APP_IDENTITY = Object.freeze({
	userAgent: Object.freeze({ custom: `lanna/${packageMetadata.version}` }),
	attribution: Object.freeze({ name: packageMetadata.name, url: packageMetadata.homepage }),
});

export type { ThinkingLevel };

export interface PiEngine {
	model: Model<Api>;
	streamFn: StreamFunction;
	level?: ThinkingLevel;
}

export interface EngineSpec {
	provider: string;
	id: string;
	thinkingLevel?: ThinkingLevel;
}

let models: ReturnType<typeof createModels> | undefined;

export function piModels() {
	if (models) return models;
	const credentials = getSubscriptionCredentials();
	models = createModels({ identity: APP_IDENTITY, ...(credentials && { credentials }) });
	for (const provider of [...builtinProviders(), ...subscriptionProviders()]) models.setProvider(provider);
	return models;
}

onSubscriptionCredentialsChange(() => {
	models = undefined;
});

setModelNameLookup((provider, id) => piModels().getModel(provider, id)?.name);

function engineAt(model: Model<Api>, level: ThinkingLevel): PiEngine {
	const reasoning = level === "off" ? undefined : level;
	return {
		model,
		level,
		streamFn: (requested, context, options) => piModels().streamSimple(requested, context, { ...options, reasoning }),
	};
}

export function piEngineForSpec({ provider, id, thinkingLevel }: EngineSpec): PiEngine {
	const model = piModels().getModel(provider, id);
	if (!model) throw new Error(`${provider} has no model called ${id}`);
	return engineAt(
		model,
		thinkingLevel ? clampThinkingLevel(model, thinkingLevel) : defaultThinkingLevel(getSupportedThinkingLevels(model)),
	);
}

export function withThinkingLevel(engine: PiEngine, wanted: ThinkingLevel): PiEngine {
	const model = piModels().getModel(engine.model.provider, engine.model.id);
	if (!model) return engine;
	const level = wanted === "off" ? "off" : clampThinkingLevel(model, wanted);
	return level === engine.level ? engine : engineAt(model, level);
}

export function upgradeThinkingLevel(engine: PiEngine, least: ThinkingLevel): PiEngine {
	const current = THINKING_LEVELS.indexOf(engine.level ?? "off");
	return current >= THINKING_LEVELS.indexOf(least) ? engine : withThinkingLevel(engine, least);
}

const NO_USAGE: AssistantMessage["usage"] = {
	input: 0,
	output: 0,
	cacheRead: 0,
	cacheWrite: 0,
	totalTokens: 0,
	cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
};

export function verbatimEngine(text: string, model: Model<Api>): PiEngine {
	const replyWith = (written: string): AssistantMessage => ({
		role: "assistant",
		content: [{ type: "text", text: written }],
		api: model.api,
		provider: model.provider,
		model: model.id,
		usage: NO_USAGE,
		stopReason: "stop",
		timestamp: Date.now(),
	});
	const streamFn: StreamFunction = () => {
		const stream = createAssistantMessageEventStream();
		const empty = replyWith("");
		const reply = replyWith(text);
		// pi-agent-core starts streaming before a subscriber attaches, so delivery waits one microtask.
		queueMicrotask(() => {
			stream.push({ type: "start", partial: empty });
			stream.push({ type: "text_start", contentIndex: 0, partial: empty });
			stream.push({ type: "text_delta", contentIndex: 0, delta: text, partial: reply });
			stream.push({ type: "text_end", contentIndex: 0, content: text, partial: reply });
			stream.push({ type: "done", reason: "stop", message: reply });
			stream.end(reply);
		});
		return stream;
	};
	return { model, level: "off", streamFn };
}
