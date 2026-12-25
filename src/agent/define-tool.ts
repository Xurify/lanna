import type { AgentTool, AgentToolResult } from "@earendil-works/pi-agent-core";
import type { Static, TSchema } from "typebox";
import { decodeQuotedValues } from "./quoted-values.ts";

const CALL_LIMIT_MS = 30_000;
const WIND_DOWN_MS = 250;

export interface ToolReply {
	text: string;
	images?: readonly { data: string; mimeType: string }[];
	details?: unknown;
}

export interface ToolCall {
	id: string;
	signal: AbortSignal;
	progress: (line: string) => void;
}

interface ToolSpec<Input extends TSchema> {
	name: string;
	description: string;
	parameters: Input;
	limitMs?: number;
	inOrder?: boolean;
	run: (input: Static<Input>, call: ToolCall) => string | ToolReply | Promise<string | ToolReply>;
}

function seconds(ms: number): string {
	return ms < 1000 ? `${ms} ms` : `${Math.round(ms / 1000)} s`;
}

async function runWithin<T>(
	toolName: string,
	limitMs: number,
	turn: AbortSignal | undefined,
	work: (signal: AbortSignal) => T | Promise<T>,
): Promise<T> {
	const limit = new AbortController();
	const limitTimer = setTimeout(() => limit.abort(), limitMs);
	const signal = turn ? AbortSignal.any([turn, limit.signal]) : limit.signal;
	let windDown: ReturnType<typeof setTimeout> | undefined;
	let abandon: (reason: Error) => void = () => {};
	const abandoned = new Promise<never>((_resolve, reject) => {
		abandon = reject;
	});
	const startWindDown = () => {
		const reason = turn?.aborted
			? `${toolName} was stopped.`
			: `${toolName} took longer than ${seconds(limitMs)}, so its result was dropped.`;
		windDown = setTimeout(() => abandon(new Error(reason)), WIND_DOWN_MS);
	};
	// An AbortSignal that is already aborted never fires its "abort" event.
	if (signal.aborted) startWindDown();
	else signal.addEventListener("abort", startWindDown, { once: true });
	try {
		return await Promise.race([Promise.resolve(signal).then(work), abandoned]);
	} finally {
		signal.removeEventListener("abort", startWindDown);
		clearTimeout(limitTimer);
		clearTimeout(windDown);
	}
}

function toResult(reply: string | ToolReply): AgentToolResult<unknown> {
	if (typeof reply === "string") return { content: [{ type: "text", text: reply }], details: reply };
	const images = (reply.images ?? []).map((image) => ({ type: "image" as const, ...image }));
	return { content: [{ type: "text", text: reply.text }, ...images], details: reply.details ?? null };
}

export function defineTool<Input extends TSchema>(spec: ToolSpec<Input>): AgentTool<any> {
	return {
		name: spec.name,
		label: spec.name,
		description: spec.description,
		parameters: spec.parameters,
		executionMode: spec.inOrder ? "sequential" : "parallel",
		prepareArguments: (input: unknown) => decodeQuotedValues(input, spec.parameters),
		execute: async (id, input, turn, onUpdate) => {
			const progress = (line: string) => onUpdate?.({ content: [{ type: "text", text: line }], details: undefined });
			const reply = await runWithin(spec.name, spec.limitMs ?? CALL_LIMIT_MS, turn, (signal) =>
				spec.run(input as Static<Input>, { id, signal, progress }),
			);
			return toResult(reply);
		},
	};
}

export function toolRecord(tools: readonly AgentTool<any>[]): Record<string, AgentTool<any>> {
	return Object.fromEntries(tools.map((tool) => [tool.name, tool]));
}
