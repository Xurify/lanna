export type AiStatus =
	| { ready: true; model: string }
	| { ready: false; reason: "no-model" | "no-key"; provider?: string };
