import assert from "node:assert/strict";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { after, before, describe, it } from "node:test";
import { createFauxCore, fauxAssistantMessage, fauxText, fauxToolCall, type Message } from "@earendil-works/pi-ai";
import { researchWeb } from "../src/agent/web/researcher.ts";
import { webTools } from "../src/agent/web/tools.ts";
import type { SearchProvider } from "../src/core/search.ts";
import { pdfWith } from "./fixtures/pdf-with.ts";
import { stubSafeFetch } from "./fixtures/stub-safe-fetch.ts";

const PDF = pdfWith(["The first page.", "Page two holds the genitive plural."]);

function answering(body: string | Uint8Array, type: string, status = 200): typeof fetch {
	return (async () => new Response(body as BodyInit, { status, headers: { "content-type": type } })) as typeof fetch;
}

describe("the researcher's tools", () => {
	let downloads = "";
	before(async () => {
		downloads = await fs.mkdtemp(path.join(os.tmpdir(), "lanna-web-research-"));
	});
	after(() => fs.rm(downloads, { recursive: true, force: true }));

	function toolbox(search?: () => SearchProvider | null) {
		const tools = webTools({ search, downloads });
		return async (name: string, input: object) => {
			const { content } = await tools.find((tool) => tool.name === name)!.execute("call", input);
			return content[0]!.type === "text" ? content[0]!.text : "";
		};
	}

	it("search uses the key that is set at that moment and says plainly when there is none", async () => {
		let engine: SearchProvider | null = null;
		const asked: unknown[] = [];
		const run = toolbox(() => engine);
		assert.match(await run("web_search", { query: "dvaja" }), /Web search is not set up/);
		engine = {
			search: async (query: string, count: number) => {
				asked.push([query, count]);
				return [{ title: "Dvaja", url: "https://example.com/dvaja", snippet: "for men" }];
			},
		} as SearchProvider;
		assert.equal(await run("web_search", { query: "dvaja" }), "Dvaja\nhttps://example.com/dvaja\nfor men");
		assert.deepEqual(asked, [["dvaja", 5]]);
	});

	it("reads an article as markdown with its address and status", async () => {
		const html = `<html><head><title>Lokál</title></head><body><article><h1>Lokál</h1><p>${"Po predložke v stojí lokál. ".repeat(20)}</p></article></body></html>`;
		const restore = stubSafeFetch(answering(html, "text/html"));
		try {
			const text = await toolbox()("web_read", { url: "https://example.com/lokal" });
			assert.match(text, /^Source: https:\/\/example\.com\/lokal \(HTTP 200\)\n\n# Lokál/);
			assert.match(text, /Po predložke v stojí lokál/);
		} finally {
			restore();
		}
	});

	it("opens a PDF from the web and then reads and searches that one", async () => {
		const restore = stubSafeFetch(answering(PDF, "application/pdf"));
		try {
			const run = toolbox();
			await assert.rejects(run("pdf_text", { pages: "1" }), /No PDF is open yet/);
			assert.match(await run("web_read", { url: "https://example.com/a.pdf" }), /Open it with web_open_pdf/);
			assert.match(await run("web_open_pdf", { url: "https://example.com/a.pdf" }), /^Pages: 2/);
			assert.match(await run("pdf_text", { pages: "2" }), /^--- Page 2 ---\nPage two holds/);
			assert.match(await run("pdf_find", { query: "GENITIVE" }), /^p\. 2, line 1/);
			await assert.rejects(run("pdf_text", { pages: "7" }), /matches no page\. The document has 2/);
		} finally {
			restore();
		}
	});

	it("reports what is wrong with an address", async () => {
		const run = toolbox();
		await assert.rejects(run("web_read", { url: "ftp://example.com/a" }), /is not a web address/);
		const restoreHtml = stubSafeFetch(answering("<html></html>", "text/html"));
		await assert.rejects(run("web_open_pdf", { url: "https://example.com/a" }), /is not a PDF/);
		restoreHtml();
		const restoreMissing = stubSafeFetch(answering("gone", "text/html", 404));
		await assert.rejects(run("web_read", { url: "https://example.com/a" }), /example\.com answered 404/);
		restoreMissing();
	});
});

describe("the researcher", () => {
	it("goes on to a known address when search is not set up", async () => {
		const url = "https://example.com/source";
		const seen: Message[] = [];
		const faux = createFauxCore({});
		faux.setResponses([
			fauxAssistantMessage([fauxToolCall("web_search", { query: "lokál" }, { id: "search" })], {
				stopReason: "toolUse",
			}),
			(context) => {
				seen.push(context.messages.at(-1) as Message);
				return fauxAssistantMessage([fauxToolCall("web_read", { url }, { id: "read" })], { stopReason: "toolUse" });
			},
			(context) => {
				seen.push(context.messages.at(-1) as Message);
				return fauxAssistantMessage([fauxText(`## Summary\nChecked. [Source](${url})`)]);
			},
		]);
		const restore = stubSafeFetch(answering("The locative follows v.", "text/plain"));
		try {
			const engine = { model: faux.getModel(), streamFn: faux.streamSimple };
			assert.equal(await researchWeb("Which case?", { engine }), `## Summary\nChecked. [Source](${url})`);
		} finally {
			restore();
		}
		assert.match(JSON.stringify(seen[0]), /Web search is not set up/);
		assert.match(JSON.stringify(seen[1]), /The locative follows v/);
	});
});
