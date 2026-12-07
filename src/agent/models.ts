import {
	clampThinkingLevel,
	createAssistantMessageEventStream,
	createModels,
	getSupportedThinkingLevels,
	type Api,
	type AssistantMessage,
	type CredentialStore,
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

/** App identity is immutable and shared by Models and every native Agent.
 * Agent's default Pi attribution otherwise overrides the Models identity. */
export const APP_IDENTITY = Object.freeze({
	userAgent: Object.freeze({ custom: `lanna/${packageMetadata.version}` }),
	attribution: Object.freeze({ name: packageMetadata.name, url: packageMetadata.homepage }),
});

/**
 * The one engine factory every agent's model comes from (the pi-ai swap).
 * BYOK ALL THE WAY DOWN (owner, 2026-09-22):
 * there are no factory pins — every engine resolves from a RESOLVED SPEC
 * (the settings chain's output) and the one builder here wires it to
 * pi-ai's federated catalogs.
 *
 * An "engine" is the model + the stream function the agent loop runs on —
 * the two things a test fake replaces. Production engines resolve the model
 * from pi-ai's static catalogs and stream through the same Models
 * collection.
 */

export interface PiEngine {
	model: Model<Api>;
	streamFn: StreamFunction;
	/** The resolved (config-or-settings, CLAMPED) thinking level —
	 *  observability + tests; the streamFn pins it anyway. */
	level?: ThinkingLevel;
}

export type { ThinkingLevel };

let collection: ReturnType<typeof createModels> | undefined;
let subscriptionCredentials: CredentialStore | undefined;

/** The server hands in where subscription sign-ins are kept before the first model is resolved; tests may leave it unset. */
export function useSubscriptionCredentials(store: CredentialStore): void {
	subscriptionCredentials = store;
	collection = undefined;
}

/** Every builtin provider plus the three subscription sign-ins. API keys reach pi-ai through the environment (the keys seam reflects saved keys into it); subscription tokens through the credential store. */
export function piModels() {
	if (!collection) {
		collection = createModels({
			identity: APP_IDENTITY,
			...(subscriptionCredentials ? { credentials: subscriptionCredentials } : {}),
		});
		for (const provider of builtinProviders()) collection.setProvider(provider);
		for (const provider of subscriptionProviders()) collection.setProvider(provider);
	}
	return collection;
}
/** A fully-resolved model pin — the shape every engine now comes from:
 *  the settings-resolution chain's output (role override → slot, or the
 *  chat's conversation chain). thinkingLevel is OPTIONAL: unset means
 *  the baked default resolves here (owner 2026-09-22) — the first entry
 *  of DEFAULT_THINKING_ORDER the model supports. */
interface ResolvedModelSpec {
	provider: string;
	id: string;
	thinkingLevel?: ThinkingLevel;
}

/** The first entry of the baked default order the model supports (owner,
 *  2026-09-22). A non-reasoning model reports exactly ["off"], so the
 *  order walk lands there naturally. */
function defaultThinkingLevel(model: Model<Api>): ThinkingLevel {
	const supported = getSupportedThinkingLevels(model);
	for (const level of DEFAULT_THINKING_ORDER) {
		if (supported.includes(level)) return level;
	}
	return supported[0] ?? "off";
}

/** The production engine for a RESOLVED spec (model slots wave,
 *  2026-09-20): provider-aware catalog lookup + thinking clamp. The API
 *  key is resolved by pi-ai itself from the environment per request (the
 *  keys seam reflects file-saved keys into env), so the engine never
 *  hardcodes OpenRouter's. */
export function piEngineForSpec(spec: ResolvedModelSpec): PiEngine {
	const models: Models = piModels();
	const model = models.getModel(spec.provider, spec.id);
	if (!model) {
		throw new Error(`${spec.provider} catalog has no model ${spec.id}`);
	}
	// UNSET level → the baked default order (first entry the model
	// supports); SET level → pi's native nearest-clamp (model swaps keep
	// the user's intent and adapt honestly).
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
		// pi-agent-core starts streaming before registerTurn attaches; defer delivery one microtask so subscribers and turn registration never miss completion.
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

/** The LEGACY role entry point — BYOK made it an honest THROWER (owner,
 *  2026-09-22): no factory pins exist to fall back to, and this module
 *  cannot read settings (architecture law — the agent layer never
 *  imports the server layer). Production resolves the chain in
 *  src/server/turn/gates.ts and ALWAYS injects engines; reaching this means a
 *  wiring bug, so it fails loudly instead of guessing a model. */
export function piEngineFor(role: ModelRole): PiEngine {
	throw new Error(`no configured model for role "${role}" — set your model slots (settings → models)`);
}
