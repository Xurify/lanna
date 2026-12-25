import { aiSlot } from "./ai-status.ts";
import type { NamedEngine } from "./engines.ts";

export function hasStoryModel(): boolean {
	return aiSlot("cheap") !== null;
}

export async function loadStoryEngine(): Promise<NamedEngine | null> {
	if (!hasStoryModel()) return null;
	const { slotEngine } = await import("./engines.ts");
	return slotEngine("cheap", "off");
}
