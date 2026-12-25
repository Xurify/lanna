import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { chatTools } from "../src/agent/tools/chat.ts";
import { referencePassages } from "../src/agent/tools/language.ts";
import { analyzeChats } from "../src/core/chat-analysis.ts";
import { chatScore, questionOpen, type ChatAnswer } from "../src/core/chat-answers.ts";
import { learnerLines } from "../src/core/chat-lines.ts";

const mistake = {
	verdict: "wrong",
	given: "s sestra",
	expected: "so sestrou",
	focus: "the instrumental after s",
} as const;
const noticed = { type: "tool-grade", input: { ...mistake, unprompted: true } };
const user = (text: string) => ({ role: "user", parts: [{ type: "text", text }] });
const tutor = (...parts: { type: string; input?: unknown }[]) => ({ role: "assistant", parts });

describe("a mistake in a message the learner wrote on their own", () => {
	it("is recorded, and only when it is a mistake", async () => {
		const recorded: unknown[] = [];
		const { grade } = chatTools({ answers: { record: (answer) => recorded.push(answer) } });
		await grade!.execute("1", { ...mistake, unprompted: true });
		await grade!.execute("2", { ...mistake, verdict: "right", unprompted: true });
		assert.deepEqual(recorded, [{ ...mistake, hinted: false, unprompted: true }]);
	});

	it("reaches Mistakes without counting as an answered question", () => {
		const answer = { at: "2026-12-24T10:00:00.000Z", chatId: "chat", hinted: false, unit: "ins-fem" };
		const answers: ChatAnswer[] = [
			{ ...answer, ...mistake, unprompted: true },
			{ ...answer, ...mistake, verdict: "right", given: "so sestrou" },
		];
		const analysis = analyzeChats(answers, new Date("2026-12-25T10:00:00.000Z"));
		assert.deepEqual([analysis.answers, analysis.firstTryRight, analysis.misses, analysis.unprompted], [1, 1, 0, 1]);
		assert.deepEqual([analysis.units, analysis.topics[0]?.lastGiven, analysis.samples.length], [[], "s sestra", 1]);
	});

	it("leaves the open question open and the learner's line unmarked", () => {
		const chat = [user("Hi"), tutor({ type: "tool-pose" }), user("Idem s sestra, prečo?"), tutor(noticed)];
		assert.equal(questionOpen(chat), true);
		assert.equal(chatScore(chat).asked, 0);
		assert.deepEqual(learnerLines([...chat.slice(0, 2), user("so sestrou"), tutor(noticed)]).get(2), {
			kind: "answer",
			grade: null,
		});
	});
});

describe("the language reference", () => {
	it("answers in the language that is asked about", () => {
		for (const [profile, name, query] of [
			["slovak", "Slovak", "locative v parku"],
			["russian", "Russian", "genitive after два три четыре"],
			["estonian", "Estonian", "partitive object after ei"],
		] as const)
			assert.match(referencePassages(query, profile), new RegExp(`^Passages from the ${name} reference`), profile);
		assert.match(referencePassages("zzz", "russian"), /^Nothing in the Russian reference/);
	});
});
