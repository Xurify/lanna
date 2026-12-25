import { createFauxCore, type Context, type FauxResponseStep } from "@earendil-works/pi-ai";
import type { PiEngine } from "../../src/agent/models.ts";

export interface ScriptedTutor {
	engine: PiEngine;
	heard: Context["messages"][];
}

export function scriptedTutor(...replies: FauxResponseStep[]): ScriptedTutor {
	const heard: Context["messages"][] = [];
	const core = createFauxCore({ provider: "anthropic", models: [{ id: "claude-haiku-5-5" }] });
	core.setResponses(
		replies.map((reply) => (context, options, state, model) => {
			heard.push([...context.messages]);
			return typeof reply === "function" ? reply(context, options, state, model) : reply;
		}),
	);
	return { engine: { model: core.getModel(), streamFn: core.streamSimple }, heard };
}
