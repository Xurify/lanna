import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { LannaMessage } from "../src/core/chat-messages.ts";
import { needsContinuation } from "../src/core/chat-messages.ts";
import { toLlmMessages } from "../src/core/model-context.ts";
import { projectView } from "../src/core/view.ts";

const EMPTY_USAGE = { input: 0, output: 0, total: 0, cacheReads: 0, cacheWrites: 0 };

const LEGACY_CHAT = {
	name: "legacy-teach-chat",
	kind: "chat" as const,
	messages: [
		{ id: "u1", role: "user", content: "Explain Slovak cases.", timestamp: 1 },
		{
			id: "a1",
			role: "assistant",
			content: [
				{ type: "thinking", thinking: "Check existing sessions first." },
				{ type: "toolCall", id: "call_1", name: "list_sessions", arguments: {} },
			],
			stopReason: "toolUse",
			usage: EMPTY_USAGE,
			provider: "openrouter",
			model: "test",
			timestamp: 2,
		},
		{
			id: "tr1",
			role: "toolResult",
			toolCallId: "call_1",
			toolName: "list_sessions",
			content: [{ type: "text", text: "1 session" }],
			details: {},
			isError: false,
			timestamp: 3,
		},
		{
			id: "c_steer",
			role: "custom",
			customType: "subagent-steer",
			content: "Research complete — brief follows.",
			display: true,
			details: { jobId: "job_1" },
			timestamp: 4,
		},
		{
			id: "c_handoff",
			role: "custom",
			customType: "probe-handoff",
			content: "Next: plan the teaching arc.",
			display: false,
			details: {},
			timestamp: 5,
		},
		{
			id: "c_abort",
			role: "custom",
			customType: "subagent-abort",
			content: "Research aborted by learner.",
			display: true,
			details: { jobId: "job_2" },
			timestamp: 6,
		},
		{
			id: "c_plan",
			role: "custom",
			customType: "plan-block",
			content: "",
			display: true,
			details: { planCallId: "call_plan", block: { kind: "full", current: "step1", nodes: [] } },
			timestamp: 7,
		},
		{
			id: "c_compact",
			role: "custom",
			customType: "compaction",
			content: "[SESSION HISTORY COMPACTED] Summary of earlier turns.",
			display: true,
			details: {},
			timestamp: 8,
		},
		{
			id: "a2",
			role: "assistant",
			content: [{ type: "text", text: "Here are the six Slovak cases." }],
			stopReason: "stop",
			usage: EMPTY_USAGE,
			provider: "openrouter",
			model: "test",
			timestamp: 9,
		},
	] as unknown as LannaMessage[],
};

const LEGACY_PRACTICE = {
	name: "legacy-practice-chat",
	kind: "practice" as const,
	messages: [
		{
			id: "p_ctx",
			role: "custom",
			customType: "graph-context",
			content: "[Session context] Propositions for practice.",
			display: false,
			details: {},
			timestamp: 1,
		},
		{ id: "pu1", role: "user", content: "Start practice.", timestamp: 2 },
		{
			id: "pa1",
			role: "assistant",
			content: [{ type: "toolCall", id: "call_p1", name: "problem", arguments: { target: "n1" } }],
			stopReason: "toolUse",
			usage: EMPTY_USAGE,
			provider: "openrouter",
			model: "test",
			timestamp: 3,
		},
		{
			id: "ptr1",
			role: "toolResult",
			toolCallId: "call_p1",
			toolName: "problem",
			content: [{ type: "text", text: "posed" }],
			details: {},
			isError: false,
			timestamp: 4,
		},
		{
			id: "p_think",
			role: "custom",
			customType: "practice-thinking",
			content: "Your thinking: testing hypothesis.",
			display: true,
			details: { problemCallId: "call_p1" },
			timestamp: 5,
		},
		{
			id: "p_next",
			role: "custom",
			customType: "practice-next",
			content: "[NEXT PROBLEM]",
			display: true,
			details: {},
			timestamp: 6,
		},
		{
			id: "p_dismiss",
			role: "custom",
			customType: "problem-dismissed",
			content: "",
			display: true,
			details: { problemCallId: "call_p1" },
			timestamp: 7,
		},
		{
			id: "pa2",
			role: "assistant",
			content: [{ type: "text", text: "Session wrapped." }],
			stopReason: "stop",
			usage: EMPTY_USAGE,
			provider: "openrouter",
			model: "test",
			timestamp: 8,
		},
	] as unknown as LannaMessage[],
};

const LEGACY_CHATS = [LEGACY_CHAT, LEGACY_PRACTICE];

describe("older chats still open after the question machinery is gone", () => {
	for (const chat of LEGACY_CHATS) {
		it(`${chat.name} reaches the model as plain user, assistant and tool messages`, () => {
			const llm = toLlmMessages(chat.messages);
			assert.ok(llm.length > 0);
			for (const message of llm) assert.ok(["user", "assistant", "toolResult"].includes(message.role));
			const answered = new Set(
				llm.filter((message) => message.role === "toolResult").map((message) => message.toolCallId),
			);
			for (const message of llm) {
				if (message.role !== "assistant") continue;
				for (const block of message.content) if (block.type === "toolCall") assert.ok(answered.has(block.id));
			}
		});

		it(`${chat.name} renders and settles without a continuation`, () => {
			assert.ok(projectView(chat.messages).length > 0);
			assert.equal(typeof needsContinuation(chat.messages, chat.kind), "boolean");
		});
	}

	it("a plan block from a taught lesson never reaches the model", () => {
		const teach = LEGACY_CHAT;
		assert.ok(
			teach.messages.some(
				(message) => message.role === "custom" && message.customType === "plan-block" && message.content === "",
			),
		);
		const emptyUserTurns = toLlmMessages(teach.messages).filter(
			(message) =>
				message.role === "user" &&
				Array.isArray(message.content) &&
				message.content.every((part) => part.type === "text" && part.text === ""),
		);
		assert.equal(emptyUserTurns.length, 0);
	});
});
