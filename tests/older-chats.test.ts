import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { exportChatMarkdown } from "../src/core/chat-export.ts";
import type { LannaMessage } from "../src/core/chat-messages.ts";
import { toLlmMessages } from "../src/core/model-context.ts";
import { replyOwed } from "../src/core/reply-owed.ts";
import { projectView } from "../src/core/view.ts";
import { asked, call, marker, replied, resultOf } from "./helpers/chat-record.ts";

const pick = call("quiz", { question: "Which word is feminine?" });
const recall = call("recall", { question: "Say: this house" });
const lost = call("ask_user_question", { question: "Cases or verbs first?" });
const TAUGHT_CHAT: LannaMessage[] = [
	asked("Teach me the Slovak demonstratives."),
	marker("subagent-steer", "Research complete."),
	marker("plan-block", "", { planCallId: "plan", block: { kind: "full", nodes: [] } }),
	replied([{ type: "text", text: "Slovak has ten, tá, to." }, pick]),
	resultOf(pick, { questionText: "Which word is feminine: ten, tá or to?", correct: true, note: "tá ends in á" }),
	replied([recall]),
	resultOf(recall, { questionText: "Say: this house", dontKnow: true }),
	replied([lost]),
	resultOf(lost, { questionText: "Cases or verbs first?", answers: ["Cases"] }),
	replied("Then cases it is."),
];

const problem = call("problem", { statement: "Put *dobrý muž* in the accusative.", modelSolution: "dobrého muža" });
const conclude = call("conclude", { outcome: "solvedWithHints", verdict: "You found the animate ending." });
const PRACTICE_CHAT: LannaMessage[] = [
	marker("graph-context", "[Session context] Accusative."),
	asked("Accusative endings, please."),
	replied([problem]),
	resultOf(problem),
	marker("practice-thinking", "My thinking: the animate ending."),
	asked("dobrého muža"),
	replied([conclude]),
	resultOf(conclude),
	marker("practice-next", "[NEXT PROBLEM]"),
	marker("problem-dismissed", "", { problemCallId: "another" }),
];

const CHATS = { "a chat from when the tutor taught by plan": TAUGHT_CHAT, "a practice chat": PRACTICE_CHAT };

const pageText = (chat: LannaMessage[]) =>
	projectView(chat)
		.flatMap((message) => message.parts.map((part) => `${part.heading ?? ""} ${part.text ?? ""}`))
		.join("\n");

for (const [name, chat] of Object.entries(CHATS)) {
	describe(name, () => {
		it("reaches the tutor as plain messages it can answer", () => {
			for (const message of toLlmMessages(chat)) {
				assert.ok(["user", "assistant", "toolResult"].includes(message.role));
			}
			assert.doesNotMatch(JSON.stringify(toLlmMessages(chat)), /plan-block|planCallId/);
		});

		it("does not make the tutor speak first", () => {
			for (let length = 1; length <= chat.length; length++) assert.equal(replyOwed(chat.slice(0, length)), false);
		});

		it("shows no machinery", () => {
			assert.doesNotMatch(pageText(chat), /NEXT PROBLEM|Session context|Research complete|undefined/);
		});
	});
}

describe("exercises the app no longer gives", () => {
	it("stay readable: the question, how it went, and the learner's thinking", () => {
		const page = pageText(TAUGHT_CHAT);
		assert.match(
			page,
			/Which word is feminine: ten, tá or to\?\s+You got it right\.\s+\*Your thinking: tá ends in á\*/,
		);
		assert.match(page, /Say: this house\s+You did not know\./);
		assert.match(page, /You answered: Cases/);
	});

	it("show a problem with its outcome and the model answer", () => {
		const page = pageText(PRACTICE_CHAT);
		assert.match(page, /Exercise Put \*dobrý muž\* in the accusative\./);
		assert.match(page, /Solved with hints\.\*\* You found the animate ending\.\s+\*\*Model answer\*\*\s+dobrého muža/);
	});

	it("are in the text file too", () => {
		const file = exportChatMarkdown(PRACTICE_CHAT, { title: "Accusative" });
		assert.match(file, /## Tutor\n\n### Exercise\n\nPut \*dobrý muž\*/);
		assert.match(file, /dobrého muža/);
	});

	it("leave out one that failed", () => {
		const chat = [
			asked("Quiz me"),
			replied([pick]),
			resultOf(pick, {}, { isError: true }),
			replied("Let me ask differently."),
		];
		assert.doesNotMatch(pageText(chat), /Quiz\b(?! me)/);
	});
});
