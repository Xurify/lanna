import { piEngineForSpec, type PiEngine } from "../agent/models.ts";
import { storyModelSpec } from "./story-engine.ts";

export function storyEngine(): { engine: PiEngine; model: string } | null {
	const spec = storyModelSpec();
	if (!spec) return null;
	return { engine: piEngineForSpec(spec), model: `${spec.provider}:${spec.id}` };
}
