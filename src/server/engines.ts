import type { ThinkingLevel } from "@earendil-works/pi-agent-core";
import { piEngineForSpec, piModels, type PiEngine } from "../agent/models.ts";
import type { ModelChoice } from "../core/settings.ts";
import { readSettings } from "../store/settings.ts";
import { aiSlot } from "./ai-status.ts";

export interface NamedEngine {
	engine: PiEngine;
	model: string;
}

export function engineOf({ model, thinkingLevel }: ModelChoice): PiEngine {
	return piEngineForSpec({ ...model, thinkingLevel });
}

export function slotEngine(prefer: "strong" | "cheap", thinkingLevel?: ThinkingLevel): NamedEngine | null {
	const choice = aiSlot(prefer);
	if (!choice) return null;
	const { provider, id } = choice.model;
	return { engine: engineOf(thinkingLevel ? { ...choice, thinkingLevel } : choice), model: `${provider}:${id}` };
}

function readsImages({ model }: ModelChoice): boolean {
	return piModels().getModel(model.provider, model.id)?.input.includes("image") ?? false;
}

export function pictureEngine(): PiEngine | null {
	const { vision, strong, cheap } = readSettings()?.models ?? {};
	const choices = [vision, strong, cheap].filter((choice) => choice !== undefined);
	const chosen = choices.find(readsImages) ?? choices[0];
	return chosen ? engineOf(chosen) : null;
}
