import type { ClientVoiceUsage } from "@/src/core";

export function reportVoiceUsage(usage: ClientVoiceUsage): void {
	// keepalive lets the report outlive a page the learner is leaving.
	void fetch("/api/usage/voice", {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: JSON.stringify(usage),
		keepalive: true,
	}).catch(() => undefined);
}
