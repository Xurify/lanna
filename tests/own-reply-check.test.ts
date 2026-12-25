/**
 * The tutor's own Slovak is checked once before a pose or grade commits the
 * reply (ownSlipOf in src/agent/own-reply.ts).
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createFauxCore, fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-ai";
import { ownSlipOf } from "../src/agent/own-reply.ts";
import { createChatAgent } from "../src/agent/teacher-agent.ts";
import { ownReplyNote } from "../src/core/slovak-check.ts";

const said = (text: string) => ({ role: "user", content: text });
const wrote = (text: string) => ({ role: "assistant", content: [{ type: "text", text }] });
const POSE = { answer: "They left without me.", focus: "bezo mňa" };
const sentBack = (text: string) => ({ role: "toolResult", content: [{ type: "text", text }] });

describe("the check on the tutor's own reply", () => {
	it("reads every reply part since the learner's last message, against that message", () => {
		const slip = ownSlipOf([said("Translate: they left without me."), wrote("Odišli bez mňa.")], (r, l) =>
			ownReplyNote(r, l),
		);
		assert.match(slip!, /bezo mňa/);
	});

	it("sends a reply back once only", () => {
		const first = ownReplyNote("Odišli bez mňa.", "?")!;
		const turn = [said("?"), wrote("Odišli bez mňa."), sentBack(first), wrote("Odišli bez mňa.")];
		assert.equal(
			ownSlipOf(turn, (r, l) => ownReplyNote(r, l)),
			null,
		);
	});

	it("holds a pose in the real chat loop, hands the model the fix, and lets the corrected reply commit", async () => {
		const seen: string[] = [];
		const faux = createFauxCore({});
		faux.setResponses([
			() =>
				fauxAssistantMessage(
					[fauxText("Odišli bez mňa. Now you: translate it."), fauxToolCall("pose", POSE, { id: "p1" })],
					{ stopReason: "toolUse" },
				),
			(context) => {
				seen.push(JSON.stringify(context.messages.at(-1)));
				return fauxAssistantMessage([fauxText("Correction: *bezo mňa*."), fauxToolCall("pose", POSE, { id: "p2" })], {
					stopReason: "toolUse",
				});
			},
			() => fauxAssistantMessage([fauxText("")]),
		]);
		const posed: string[] = [];
		const agent = createChatAgent(
			{ answers: { record: () => {} } },
			{ engine: { model: faux.getModel(), streamFn: faux.streamSimple }, checkReply: ownReplyNote },
		);
		agent.subscribe((event) => {
			if (event.type === "tool_execution_end" && !event.isError) posed.push(event.toolName);
		});
		await agent.prompt({ role: "user", content: "How do I say they left without me?", timestamp: Date.now() });
		assert.equal(seen[0]!.match(/bez mňa → bezo mňa/g)?.length, 1, "the model is told the fix, once");
		assert.deepEqual(posed, ["pose"], "only the corrected reply commits");
	});

	it("sends a plain reply back once, as a hidden note, and ends on the corrected reply", async () => {
		const seen: string[] = [];
		const faux = createFauxCore({});
		faux.setResponses([
			() => fauxAssistantMessage([fauxText("Odišli bez mňa.")]),
			(context) => {
				seen.push(JSON.stringify(context.messages.at(-1)));
				return fauxAssistantMessage([fauxText("Correction: *Odišli bezo mňa.*")]);
			},
			() => fauxAssistantMessage([fauxText("This reply should never be asked for.")]),
		]);
		const agent = createChatAgent(
			{ answers: { record: () => {} } },
			{ engine: { model: faux.getModel(), streamFn: faux.streamSimple }, checkReply: ownReplyNote },
		);
		await agent.prompt({ role: "user", content: "How do I say they left without me?", timestamp: Date.now() });
		assert.equal(seen.length, 1, "one follow-up turn");
		assert.equal(seen[0]!.match(/bez mňa → bezo mňa/g)?.length, 1, "the model is told the fix, once");
		const notes = agent.state.messages.filter((msg) => msg.role === "custom");
		assert.equal(notes.length, 1);
		assert.equal((notes[0] as { display?: boolean }).display, false, "the learner never sees the note");
	});

	it("ignores what the learner wrote earlier in the chat", () => {
		const turn = [said("Poď s mnou."), wrote("Hm."), said("A teraz?"), wrote("Poď so mnou.")];
		assert.equal(
			ownSlipOf(turn, (r, l) => ownReplyNote(r, l)),
			null,
		);
	});
});
