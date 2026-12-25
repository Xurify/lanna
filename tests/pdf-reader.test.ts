import assert from "node:assert/strict";
import * as path from "node:path";
import { after, before, describe, it } from "node:test";
import { createFauxCore, fauxAssistantMessage, fauxText, fauxToolCall, type Message } from "@earendil-works/pi-ai";
import type { PiEngine } from "../src/agent/models.ts";
import { readPdf } from "../src/agent/pdf/reader.ts";
import type { PagePainter } from "../src/agent/pdf/tools.ts";
import { sendCopy, unsend } from "./fixtures/sent-files.ts";

const FIXTURES = path.join(import.meta.dirname, "fixtures");
const SAMPLE = path.join(FIXTURES, "sample-3page.pdf");
const FOLDER = "pdf-reader";
const NOT_SENT = "Only the PDFs and images the learner sends with the composer's buttons can be read.";

type Step = [tool: string, input: Record<string, string | number | boolean>] | string;

function readerThat(...steps: Step[]) {
	const faux = createFauxCore({});
	const contexts: Message[][] = [];
	faux.setResponses(
		steps.map(
			(step, index) => () =>
				typeof step === "string"
					? fauxAssistantMessage([fauxText(step)])
					: fauxAssistantMessage([fauxToolCall(step[0], step[1] as never, { id: `call-${index}` })], {
							stopReason: "toolUse",
						}),
		),
	);
	const engine: PiEngine = {
		model: faux.getModel(),
		streamFn: (model, context, options) => {
			contexts.push(context.messages as Message[]);
			return faux.streamSimple(model, context, options);
		},
	};
	return { engine, contexts };
}

const paint: PagePainter = async (_file, pages) => pages.map((page) => ({ page, png: Buffer.from("png") }));

describe("reading a PDF for the tutor", () => {
	let sent: string;
	before(() => {
		sent = sendCopy(SAMPLE, path.join(FOLDER, "Course notes", "sample document.pdf"));
	});
	after(() => unsend(FOLDER));

	it("tells pages it read from pages a search only touched", async () => {
		const activity: string[] = [];
		const { engine } = readerThat(
			["pdf_outline", {}],
			["pdf_find", { query: "integral", literal: true }],
			["pdf_text", { pages: "2" }],
			["pdf_look", { pages: "3" }],
			"The law is on (p. 2).",
		);
		const result = await readPdf(
			{ path: path.join(FOLDER, "Course notes", "sample document.pdf"), question: "Which law?" },
			{ engine, paint, onActivity: (line) => activity.push(line) },
		);
		assert.deepEqual(result, {
			path: sent,
			question: "Which law?",
			brief: "The law is on (p. 2).",
			pagesRead: [2, 3],
			pagesConsulted: [1, 2, 3],
		});
		assert.deepEqual(activity, [
			"Opening the PDF",
			'Searching the PDF for "integral"',
			"Reading pages 2",
			"Looking at page 3",
		]);
	});

	it("sends back an answer written without opening a page", async () => {
		const { engine, contexts } = readerThat("It is 42.", ["pdf_text", { pages: "1" }], "It is x²/2 (p. 1).");
		const result = await readPdf({ path: sent, question: "What is the integral?" }, { engine });
		assert.equal(result.brief, "It is x²/2 (p. 1).");
		assert.match(JSON.stringify(contexts[1]!.at(-1)), /You have not opened a single page/);
	});

	it("lets the reader recover from a page it could not look at", async () => {
		const { engine, contexts } = readerThat(["pdf_look", { pages: "1" }], ["pdf_text", { pages: "1" }], "Read (p. 1).");
		const result = await readPdf(
			{ path: sent, question: "Page 1?" },
			{ engine, paint: () => Promise.reject(new Error("no canvas")) },
		);
		assert.match(JSON.stringify(contexts[1]!.at(-1)), /no canvas/);
		assert.deepEqual([result.brief, result.pagesRead], ["Read (p. 1).", [1]]);
	});

	it("fails before any model call on a file the learner did not send, a missing one and a broken one", async () => {
		const broken = sendCopy(path.join(FIXTURES, "not-a-pdf.txt"), path.join(FOLDER, "broken.pdf"));
		for (const [file, reason] of [
			[SAMPLE, NOT_SENT],
			[path.join(FOLDER, "missing.pdf"), "No such file"],
			[broken, "Invalid PDF"],
		] as const) {
			const { engine, contexts } = readerThat("never");
			const result = await readPdf({ path: file, question: "Anything" }, { engine });
			assert.ok(result.brief.startsWith(`PDF failed: ${reason}`), result.brief);
			assert.deepEqual([contexts.length, result.pagesConsulted], [0, []]);
		}
	});
});
