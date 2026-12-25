import "./helpers/scratch-home.ts";
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { fauxAssistantMessage, fauxText } from "@earendil-works/pi-ai";
import type { LannaMessage } from "../src/core/chat-messages.ts";
import {
	activeCompactionOf,
	firstKeptIndex,
	measuredTokens,
	newCompactionMarker,
	REPLY_ROOM_TOKENS,
	roughTokens,
	summaryPrompt,
	whereToCut,
} from "../src/core/compaction.ts";
import { subscribe } from "../src/core/events.ts";
import { toLlmMessages } from "../src/core/model-context.ts";
import { projectView } from "../src/core/view.ts";
import {
	compactIfLong,
	compactionInFlight,
	thresholdTokensFor,
	type CompactionPlan,
} from "../src/server/compaction.ts";
import { chatStore } from "../src/store/chats.ts";
import { asked, call, marker, replied, resultOf, usage } from "./helpers/chat-record.ts";
import { scriptedTutor } from "./helpers/scripted-tutor.ts";

const CHARACTERS_PER_TOKEN = 4;
const words = (tokens: number) => "slovo ".repeat(Math.ceil((tokens * CHARACTERS_PER_TOKEN) / 6));

function lessons(count: number, tokensEach: number): LannaMessage[] {
	return Array.from({ length: count }, (_, index) => [
		asked(`Question ${index + 1}`, `question-${index + 1}`),
		replied(`Answer ${index + 1}. ${words(tokensEach)}`, { id: `answer-${index + 1}` }),
	]).flat();
}

function summarized(
	messages: LannaMessage[],
	firstKept: string,
	notes = "Knows tento, mixes up tá and tú.",
): LannaMessage[] {
	const details = { firstKeptMessageId: firstKept, tokensBefore: 9_000, at: "2026-12-25T10:00:00.000Z" };
	return [...messages, { ...newCompactionMarker(notes, details), id: `notes-before-${firstKept}` }];
}

describe("how long a chat is", () => {
	it("trusts the last count the provider reported and estimates only what came after it", () => {
		const chat = [asked(words(50_000)), replied("Short.", { usage: usage(900, 100) }), asked("x".repeat(400))];
		assert.equal(measuredTokens(chat), 1_100);
	});

	it("ignores a stopped reply, a failed one, and a count from before the last summary", () => {
		const counted = replied("Fine.", { usage: usage(500, 0) });
		const stopped = replied("Hal", { stopReason: "aborted", usage: usage(7, 0) });
		const failed = replied("", { stopReason: "error", usage: usage(9, 0) });
		assert.equal(measuredTokens([counted, stopped, failed]), 500 + roughTokens(stopped) + roughTokens(failed));
		assert.equal(measuredTokens(summarized([asked("Ahoj"), counted], counted.id)), null);
	});

	it("counts the words, the calls and their input, never the wrapping", () => {
		assert.equal(roughTokens(asked("x".repeat(40))), 10);
		const pose = call("pose", { answer: "tá" });
		assert.equal(roughTokens(replied([pose])), Math.ceil(("pose".length + '{"answer":"tá"}'.length) / 4));
	});
});

describe("where the start of a chat is cut off", () => {
	it("keeps the newest questions that fit, from the learner's own line on", () => {
		const chat = lessons(6, 1_000);
		assert.equal(chat[whereToCut(chat, 2_500)]!.id, "question-5");
	});

	it("keeps a chat that fits whole", () => {
		assert.equal(whereToCut(lessons(3, 10), 5_000), 0);
	});

	it("never keeps a result without the call it answers", () => {
		const lookup = call("read", { path: "notes.md" });
		const chat = [
			asked("Read my notes"),
			replied([lookup]),
			resultOf(lookup, {}, { content: [{ type: "text", text: words(9_000) }] }),
			replied("You wrote about cases."),
		];
		const cut = whereToCut(chat, 2_000);
		assert.equal(chat[cut]!.role, "assistant");
		assert.equal(cut, 3);
	});

	it("starts a second cut from where the first one ended", () => {
		const once = summarized(lessons(6, 1_000), "question-4");
		assert.equal(firstKeptIndex(once), 6);
		assert.equal(once[whereToCut(once, 1_500)]!.id, "question-6");
	});

	it("reads the whole chat when a summary points at a message that is gone", () => {
		assert.equal(firstKeptIndex(summarized(lessons(2, 10), "deleted")), 0);
		assert.equal(activeCompactionOf([marker("compaction", "Notes", {})]), null);
	});
});

describe("what a summary changes", () => {
	const chat = summarized(lessons(3, 10), "question-3");

	it("gives the tutor the notes once, then the kept messages", () => {
		const sent = toLlmMessages([...chat, asked("And now?")]).map((message) => JSON.stringify(message.content));
		assert.equal(sent.length, 4);
		assert.match(sent[0]!, /Knows tento/);
		assert.match(sent[1]!, /Question 3/);
		assert.match(sent[3]!, /And now\?/);
		assert.equal(sent.filter((content) => content.includes("Knows tento")).length, 1);
	});

	it("shows the learner every message and one line where the notes begin", () => {
		const page = projectView(chat);
		assert.equal(page.length, 7);
		assert.deepEqual(
			page.flatMap((message, index) => (message.parts[0]?.type === "data-summary" ? [index] : [])),
			[4],
		);
	});

	it("asks for notes on the part that will be cut, with the notes so far", () => {
		const prompt = summaryPrompt([...chat, ...lessons(1, 5)], 6);
		assert.match(prompt, /<notes_so_far>[^]*Knows tento/);
		assert.match(prompt, /LEARNER: Question 3/);
		assert.doesNotMatch(prompt, /Question 1/);
		const [first, second, third] = [
			"## What the learner can",
			"## What was explained",
			"## Where the conversation",
		].map((heading) => prompt.indexOf(heading));
		assert.ok(first! > 0 && first! < second! && second! < third!);
	});
});

describe("summarizing a chat that has grown too long", () => {
	function longChat() {
		const { id } = chatStore.createChat("A long evening");
		chatStore.saveMessages(id, lessons(6, 6_000));
		return id;
	}
	function plan(extra: Partial<CompactionPlan> = {}): CompactionPlan {
		const { engine } = scriptedTutor(fauxAssistantMessage([fauxText("Notes from the tutor.")]));
		return { chatStore, engine, thresholdTokens: 30_000, instructionTokens: 0, ...extra };
	}
	const summaryOf = (id: string) => activeCompactionOf(chatStore.getChat(id)!.messages);

	it("writes the notes into the chat, counts what they cost, and says when it starts and ends", async () => {
		const id = longChat();
		const heard: unknown[] = [];
		const stopListening = subscribe((event) => {
			if (event.type === "compaction-changed") heard.push(event.running);
		});
		await compactIfLong(id, plan());
		stopListening();
		assert.match(summaryOf(id)!.content, /Notes from the tutor\./);
		assert.equal(summaryOf(id)!.details.firstKeptMessageId, "question-4");
		assert.equal(chatStore.getChat(id)!.turns?.[0]?.messageId, summaryOf(id)!.id);
		assert.deepEqual(heard, [true, false]);
	});

	it("leaves a chat under the limit alone", async () => {
		const id = longChat();
		await compactIfLong(id, plan({ thresholdTokens: 90_000, summarize: () => assert.fail("asked for notes") }));
		assert.equal(summaryOf(id), null);
	});

	it("writes one summary when two callers ask at once", async () => {
		const id = longChat();
		let asks = 0;
		const summarize = async () => {
			asks++;
			return { summary: "Once.", steps: [] };
		};
		const both = [compactIfLong(id, plan({ summarize })), compactIfLong(id, plan({ summarize }))];
		assert.ok(compactionInFlight(id));
		await Promise.all(both);
		assert.equal(asks, 1);
		assert.ok(!compactionInFlight(id));
	});

	it("leaves the chat as it was when the notes cannot be written, and tries again next time", async (context) => {
		context.mock.method(console, "error", () => {});
		const id = longChat();
		const before = chatStore.getChat(id)!.messages;
		await compactIfLong(id, plan({ summarize: () => Promise.reject(new Error("no answer")) }));
		assert.deepEqual(chatStore.getChat(id)!.messages, before);
		await compactIfLong(id, plan());
		assert.ok(summaryOf(id));
	});

	it("uses the learner's limit unless the model holds less", () => {
		assert.equal(thresholdTokensFor(80_000, 1_000_000), 80_000);
		assert.equal(thresholdTokensFor(80_000, 64_000), 64_000 - REPLY_ROOM_TOKENS);
		assert.equal(thresholdTokensFor(80_000, undefined), 80_000);
	});
});
