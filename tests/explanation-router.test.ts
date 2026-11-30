import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createFauxCore, fauxAssistantMessage, fauxText } from "@earendil-works/pi-ai";
import { resolveExplainTurn } from "../src/agent/explain-turn.ts";
import { explanationBank } from "../src/agent/explanation-bank.ts";
import { routeExplanationQuestion } from "../src/agent/explanation-router.ts";
import { verbatimEngine } from "../src/agent/models.ts";
import { createChatAgent } from "../src/agent/teacher-agent.ts";
import { canDeliverVerbatim, parseRouterOutput, routerSystemPrompt } from "../src/core/explanation-router.ts";
import { BANK_INTRO, findExplanationById, PARTIAL_BANK_INTRO } from "../src/core/explanation-bank.ts";
import { runPiTurn } from "../src/server/turn/stream.ts";

const shipped = explanationBank("slovak");
const validIds = new Set(shipped.map((entry) => entry.id));

describe("parseRouterOutput", () => {
	it("parses valid exact and partial routes and rejects unknown ids or coerced null exacts", () => {
		assert.deepEqual(parseRouterOutput('{"id":"locative-endings","exact":true}', validIds), {
			entryId: "locative-endings",
			exact: true,
		});
		assert.deepEqual(parseRouterOutput('```json\n{"id": "past-tense", "exact": false}\n```', validIds), {
			entryId: "past-tense",
			exact: false,
		});
		assert.deepEqual(parseRouterOutput('{"id":null,"exact":true}', validIds), {
			entryId: null,
			exact: false,
		});
		assert.deepEqual(parseRouterOutput('{"id":"not-a-real-id","exact":true}', validIds), {
			entryId: null,
			exact: false,
		});
		assert.deepEqual(parseRouterOutput("sorry I cannot output json", validIds), {
			entryId: null,
			exact: false,
		});
	});
});

describe("canDeliverVerbatim", () => {
	const sampleEntry = findExplanationById(shipped, "locative-endings")!;

	it("gates on exactness, English primary explanation language, closed question, no attachment, and novelty", () => {
		const base = {
			route: { entryId: sampleEntry.id, exact: true },
			entry: sampleEntry,
			explanationLanguages: ["en"],
			priorAssistantTexts: [],
			openQuestion: false,
			hasAttachment: false,
		};
		assert.equal(canDeliverVerbatim(base), true);
		assert.equal(canDeliverVerbatim({ ...base, route: { entryId: sampleEntry.id, exact: false } }), false);
		assert.equal(canDeliverVerbatim({ ...base, entry: null }), false);
		assert.equal(canDeliverVerbatim({ ...base, explanationLanguages: ["et"] }), false);
		assert.equal(canDeliverVerbatim({ ...base, openQuestion: true }), false);
		assert.equal(canDeliverVerbatim({ ...base, hasAttachment: true }), false);
		assert.equal(canDeliverVerbatim({ ...base, priorAssistantTexts: [sampleEntry.body] }), false);
	});
});

describe("routeExplanationQuestion and resolveExplainTurn", () => {
	it("returns verbatim for exact matches and prevents repeat verbatim delivery in the same chat", async () => {
		const faux = createFauxCore({});
		faux.setResponses([
			() => fauxAssistantMessage([fauxText('{"id":"aspect","exact":true}')]),
			() => fauxAssistantMessage([fauxText('{"id":"aspect","exact":true}')]),
		]);
		const fauxEngine = { model: faux.getModel(), streamFn: faux.streamSimple };
		const firstDecision = await resolveExplainTurn({
			profile: "slovak",
			question: "why is it čítal som dve hodiny but prečítal som to za dve hodiny?",
			routerEngine: fauxEngine,
		});
		assert.equal(firstDecision.kind, "verbatim");
		if (firstDecision.kind === "verbatim") {
			assert.equal(firstDecision.entry.id, "aspect");
			assert.ok(firstDecision.replyText.includes("Prečítal som to za dve hodiny."));
		}

		const secondDecision = await resolveExplainTurn({
			profile: "slovak",
			question: "can you recheck why prečítal som to za dve hodiny is perfective?",
			routerEngine: fauxEngine,
			priorAssistantTexts: [firstDecision.kind === "verbatim" ? firstDecision.replyText : ""],
		});
		assert.equal(secondDecision.kind, "guided");
	});

	it("marks partial and unmatched routes as guided with unmatched thinking boost flag", async () => {
		const faux = createFauxCore({});
		faux.setResponses([
			() => fauxAssistantMessage([fauxText('{"id":"past-tense","exact":false}')]),
			() => fauxAssistantMessage([fauxText('{"id":"locative-endings","exact":true}')]),
			() => fauxAssistantMessage([fauxText('{"id":null,"exact":false}')]),
		]);
		const fauxEngine = { model: faux.getModel(), streamFn: faux.streamSimple };

		const partial = await resolveExplainTurn({
			profile: "slovak",
			question: "if i am talking to one person with vy, why do i ask Kde ste boli?",
			routerEngine: fauxEngine,
		});
		assert.equal(partial.kind, "guided");
		if (partial.kind === "guided") {
			assert.equal(partial.unmatched, true);
			assert.equal(partial.entry?.id, "past-tense");
			assert.ok(partial.note?.includes(PARTIAL_BANK_INTRO));
			assert.ok(!partial.note?.includes(BANK_INTRO));
			assert.ok(partial.note?.includes("### past-tense"));
			assert.ok(partial.note?.includes("[Reference passages for this question]"));
		}

		const nonEnglishExact = await resolveExplainTurn({
			profile: "slovak",
			question: "Why is it v parku but v dome?",
			routerEngine: fauxEngine,
			explanationLanguages: ["et"],
		});
		assert.equal(nonEnglishExact.kind, "guided");
		if (nonEnglishExact.kind === "guided") {
			assert.equal(nonEnglishExact.unmatched, false);
			assert.ok(nonEnglishExact.note?.includes(BANK_INTRO));
		}

		const missed = await resolveExplainTurn({
			profile: "slovak",
			question: "why do I say verím ti for I trust you and verím v Boha for I believe in God?",
			routerEngine: fauxEngine,
		});
		assert.equal(missed.kind, "guided");
		if (missed.kind === "guided") {
			assert.equal(missed.unmatched, true);
			assert.equal(missed.entry, null);
			assert.ok(missed.note?.includes("valency-and-prepositions"));
		}
	});

	it("instructs the router never to return exact on examples, checks, pushbacks, or loose category matches", () => {
		const prompt = routerSystemPrompt(shipped);
		assert.match(prompt, /example sentences/i);
		assert.match(prompt, /pushing back/i);
		assert.match(prompt, /broad category word/i);
		assert.match(prompt, /aspect\/word pair/i);
		assert.match(prompt, /most specific catalog entry/i);
	});

	it("falls back safely without verbatim delivery when the router call errors", async () => {
		const brokenEngine = {
			model: createFauxCore({}).getModel(),
			streamFn: () => {
				throw new Error("network timeout");
			},
		};
		const routed = await routeExplanationQuestion({
			question: "Why is it v parku but v dome?",
			profile: "slovak",
			engine: brokenEngine,
		});
		assert.equal(routed.route.entryId, "locative-endings");
		assert.equal(routed.route.exact, false);
		assert.equal(routed.entry?.id, "locative-endings");
	});
});

describe("verbatimEngine inside runPiTurn", () => {
	it("streams and persists the checked explanation verbatim without an LLM call", async () => {
		const entry = findExplanationById(shipped, "imperative")!;
		const baseModel = createFauxCore({}).getModel();
		const engine = verbatimEngine(entry.body, baseModel);
		const userMessage = { role: "user" as const, content: "Why is it nezatváraj okno?", timestamp: Date.now() };
		const agent = createChatAgent(
			{ answers: { record: () => {} } },
			{
				engine,
				messages: [userMessage],
			},
		);

		let finishedMessages: unknown[] = [];
		const handle = runPiTurn({
			agent,
			onFinish: (messages) => {
				finishedMessages = messages;
			},
		});
		const wire = await new Response(handle.subscribe()).text();
		assert.ok(wire.includes('"type":"agent_end"'), "stream emits agent_end");
		assert.ok(wire.includes("data: [DONE]"), "stream ends cleanly");
		assert.equal(finishedMessages.length, 2);
		const assistant = finishedMessages[1] as { role: string; content: Array<{ type: string; text?: string }> };
		assert.equal(assistant.role, "assistant");
		assert.equal(assistant.content[0]?.text, entry.body);
	});
});
