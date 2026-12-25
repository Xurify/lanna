import type { ThinkingLevel } from "@earendil-works/pi-agent-core";

const LABELS: Record<ThinkingLevel, string> = {
	off: "Off",
	minimal: "Minimal",
	low: "Low",
	medium: "Medium",
	high: "High",
	xhigh: "Extra high",
	max: "Max",
};

export function thinkingLabel(level: string): string {
	return LABELS[level as ThinkingLevel] ?? level;
}
