import assert from "node:assert/strict";
import * as path from "node:path";
import { after, before, describe, it } from "node:test";
import type { AgentTool } from "@earendil-works/pi-agent-core";
import {
	createFauxCore,
	fauxAssistantMessage,
	fauxText,
	fauxToolCall,
	type FauxResponseStep,
} from "@earendil-works/pi-ai";
import type { PdfResult, ResearchResult } from "../src/core/contracts/jobs.ts";
import type { PiEngine } from "../src/agent/models.ts";
import { sourceTools, type SourceToolContext } from "../src/agent/tools/sources.ts";
import { sendCopy, unsend } from "./fixtures/sent-files.ts";

function fauxEngine(steps: FauxResponseStep[]): PiEngine {
	const faux = createFauxCore({ tokenSize: { min: 64, max: 64 } });
	faux.setResponses(steps);
	return { model: faux.getModel(), streamFn: faux.streamSimple };
}

function pdfReaderEngine(): PiEngine {
	return fauxEngine([
		fauxAssistantMessage([fauxToolCall("pdf_info", {}, { id: "i1" })], { stopReason: "toolUse" }),
		fauxAssistantMessage([fauxToolCall("pdf_extract", { pages: "1-2" }, { id: "e1" })], { stopReason: "toolUse" }),
		fauxAssistantMessage([fauxText("The integral rule appears on page 1 (p. 1): x dx integrates to x^2/2.")]),
	]);
}

function toolsWith(
	engines: { research?: PiEngine; pdf?: PiEngine },
	extra: Partial<SourceToolContext> = {},
): { tools: Record<"research" | "pdf", AgentTool<any>>; recorded: { model: string; calls: number }[] } {
	const recorded: { model: string; calls: number }[] = [];
	const tools = sourceTools({
		chatId: "chat_source_tools",
		engineFor: (reader) => engines[reader],
		recordUsage: (model, usage) => recorded.push({ model, calls: usage.length }),
		...extra,
	});
	return { tools, recorded };
}

async function run(tool: AgentTool<any>, input: unknown): Promise<{ text: string; details: unknown }> {
	const result = await tool.execute("call_source_1", input as never, undefined, undefined);
	const block = result.content[0];
	return { text: block?.type === "text" ? block.text : "", details: result.details };
}

describe("source tools guards and sent-files boundary", () => {
	const PDF_FIXTURE = path.join(import.meta.dirname, "fixtures", "sample-3page.pdf");
	const SENT = "source-tools";
	const relativePath = path.join(SENT, "Course notes", "sample document.pdf");
	let sent: string;

	before(() => {
		sent = sendCopy(PDF_FIXTURE, relativePath);
	});
	after(() => unsend(SENT));

	it("reports missing model, missing provider key, and researcher failure without recording phantom usage", async () => {
		const missingModel = toolsWith({});
		assert.equal(
			(await run(missingModel.tools.research, { question: "hi" })).text,
			"Research failed: no model is set for it (Settings → AI models).",
		);
		assert.deepEqual(missingModel.recorded, []);

		const missingKey = toolsWith(
			{ research: fauxEngine([]) },
			{ cannotRun: () => "No OpenRouter key is set — add one in Settings → API keys" },
		);
		assert.equal(
			(await run(missingKey.tools.research, { question: "hi" })).text,
			"Research failed: No OpenRouter key is set — add one in Settings → API keys.",
		);
		assert.deepEqual(missingKey.recorded, []);

		const failed = toolsWith({
			research: fauxEngine([
				() => {
					throw new Error("model exploded");
				},
			]),
		});
		const failureResult = await run(failed.tools.research, { question: "hi" });
		assert.equal(failureResult.text, "Research failed: model exploded.");
		assert.deepEqual((failureResult.details as ResearchResult).sources, []);
	});

	it("refuses PDFs outside the sent-files folder, unreadable files, and unset PDF models", async () => {
		const outside = toolsWith({ pdf: pdfReaderEngine() });
		const refused = await run(outside.tools.pdf, { path: PDF_FIXTURE, question: "anything" });
		assert.equal(
			refused.text,
			"PDF failed: Only the PDFs and images the learner sends with the composer's buttons can be read.",
		);
		assert.equal((refused.details as PdfResult).path, PDF_FIXTURE);
		assert.deepEqual(outside.recorded, []);

		const badPath = sendCopy(
			path.join(import.meta.dirname, "fixtures", "not-a-pdf.txt"),
			path.join(SENT, "not-a-pdf.txt"),
		);
		const unreadable = await run(toolsWith({ pdf: pdfReaderEngine() }).tools.pdf, {
			path: badPath,
			question: "anything",
		});
		assert.match(unreadable.text, /^PDF failed:/);
		assert.deepEqual((unreadable.details as PdfResult).pagesRead, []);

		const unset = toolsWith({});
		assert.equal(
			(await run(unset.tools.pdf, { path: sent, question: "anything" })).text,
			"PDF failed: no model is set for it (Settings → AI models).",
		);
		assert.deepEqual(unset.recorded, []);
	});
});
