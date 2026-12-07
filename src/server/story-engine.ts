import type { PiEngine } from "../agent/models.ts";
import { readSettings } from "../store/settings.ts";

export interface StoryModelSpec {
	provider: string;
	id: string;
	thinkingLevel: "off";
}

export function storyModelSpec(): StoryModelSpec | null {
	const models = readSettings()?.models;
	const slot = models?.cheap?.model ? models.cheap : models?.strong?.model ? models.strong : null;
	if (!slot?.model) return null;
	return { provider: slot.model.provider, id: slot.model.id, thinkingLevel: "off" };
}

export function hasStoryModel(): boolean {
	return storyModelSpec() !== null;
}

export async function loadStoryEngine(): Promise<{ engine: PiEngine; model: string } | null> {
	const spec = storyModelSpec();
	if (!spec) return null;
	const { piEngineForSpec } = await import("../agent/models.ts");
	return { engine: piEngineForSpec(spec), model: `${spec.provider}:${spec.id}` };
}
