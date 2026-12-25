import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { AgentEvent } from "@earendil-works/pi-agent-core";
import { ToolCallIdUniquifier, collectToolCallIds } from "../src/server/turn/call-ids.ts";
import { asked, call, replied, resultOf } from "./helpers/chat-record.ts";

const poses = (...ids: string[]) => replied(ids.map((id) => call("pose", {}, id)));
const answerTo = (id: string) => resultOf({ id, name: "pose" });

function play(unique: ToolCallIdUniquifier, reply: ReturnType<typeof poses>) {
	const see = (event: object) =>
		collectToolCallIds([(unique.event(event as AgentEvent) as { message: unknown }).message]);
	const [originalId] = collectToolCallIds([reply]);
	const update = see({ type: "message_start", message: reply });
	const end = see({ type: "message_end", message: reply });
	const run = unique.event({ type: "tool_execution_start", toolCallId: originalId } as AgentEvent);
	assert.deepEqual(update, end);
	assert.equal((run as { toolCallId: string }).toolCallId, end[0]);
	return end;
}

describe("tool call ids", () => {
	it("stay as the provider sent them while nothing repeats", () => {
		assert.deepEqual(play(new ToolCallIdUniquifier(["call_9"]), poses("toolu_a", "toolu_b")), ["toolu_a", "toolu_b"]);
	});

	it("get the next free suffix when an earlier turn used them", () => {
		const unique = new ToolCallIdUniquifier(["call_0", "call_0~2"]);
		assert.deepEqual(play(unique, poses("call_1", "call_0")), ["call_1", "call_0~3"]);
	});

	it("are saved as they were shown, each result beside its own call", () => {
		const earlier = [asked("Quiz me"), poses("call_0"), answerTo("call_0")];
		const unique = new ToolCallIdUniquifier(collectToolCallIds(earlier));
		const [first, second] = [poses("call_0"), poses("call_0")];
		play(unique, first);
		const turnEnd = unique.event({ type: "turn_end", message: first, toolResults: [answerTo("call_0")] } as never);
		assert.equal((turnEnd as { toolResults: { toolCallId: string }[] }).toolResults[0]!.toolCallId, "call_0~2");
		play(unique, second);
		const saved = unique.remapSettled([...earlier, first, answerTo("call_0"), second, answerTo("call_0")]);
		assert.deepEqual(collectToolCallIds(saved), ["call_0", "call_0", "call_0~2", "call_0~2", "call_0~3", "call_0~3"]);
	});
});
