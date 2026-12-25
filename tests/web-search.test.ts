import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { webSearch } from "../src/server/search.ts";
import { saveSection } from "../src/server/settings-sections.ts";
import { patchEnv, patchGlobals } from "./helpers/globals.ts";

let asked: Request;
let undo: (() => void)[] = [];

function answering(body: unknown, status = 200) {
	undo.push(
		patchGlobals({
			fetch: async (request: Request) => {
				asked = request;
				return new Response(typeof body === "string" ? body : JSON.stringify(body), { status });
			},
		}),
	);
}

function withKeys(keys: Record<string, string>) {
	undo.push(patchEnv({ CONTEXT_API_KEY: undefined, TAVILY_API_KEY: undefined, BRAVE_API_KEY: undefined, ...keys }));
}

beforeEach(() => (undo = []));
afterEach(() => undo.reverse().forEach((restore) => restore()));

describe("web search", () => {
	it("needs one key, and prefers Context, then Tavily, then Brave", async () => {
		answering({ results: [] });
		withKeys({});
		assert.equal(webSearch(), null);
		withKeys({ BRAVE_API_KEY: "brave" });
		await webSearch()!("kde", 3);
		assert.match(asked.url, /brave\.com.*q=kde&count=3/);
		withKeys({ BRAVE_API_KEY: "brave", TAVILY_API_KEY: "tavily" });
		await webSearch()!("kde", 3);
		assert.match(asked.url, /tavily/);
		withKeys({ TAVILY_API_KEY: "tavily", CONTEXT_API_KEY: "context" });
		await webSearch()!("kde", 50);
		assert.equal(asked.headers.get("authorization"), "Bearer context");
		assert.deepEqual(await asked.json(), { query: "kde", numResults: 20 });
	});

	it("reads each service's own shape and skips a result without an address", async () => {
		withKeys({ CONTEXT_API_KEY: "context" });
		const url = "https://example.com";
		answering({ results: [{ title: "A", url, highlights: { highlights: ["one", "two\nlines"] } }, { title: "B" }] });
		assert.deepEqual(await webSearch()!("kde", 5), [{ title: "A", url, snippet: "one two lines" }]);
		withKeys({ BRAVE_API_KEY: "brave" });
		answering({ web: { results: [{ url, description: "d" }] } });
		assert.deepEqual(await webSearch()!("kde", 5), [{ title: url, url, snippet: "d" }]);
	});

	it("passes on what the service said went wrong", async () => {
		withKeys({ TAVILY_API_KEY: "tavily" });
		answering({ detail: { error: "Unauthorized: invalid key" } }, 401);
		await assert.rejects(webSearch()!("kde", 5), /Tavily search answered 401: Unauthorized: invalid key/);
		withKeys({ BRAVE_API_KEY: "brave" });
		answering("<html>down</html>", 502);
		await assert.rejects(webSearch()!("kde", 5), /Brave search answered 502: <html>down/);
	});

	it("uses the chosen search engine when its key is present, and falls back otherwise", async () => {
		answering({ results: [], web: { results: [] } });
		withKeys({ CONTEXT_API_KEY: "context", BRAVE_API_KEY: "brave" });
		assert.ok(saveSection("tools", { searchEngine: "brave" }).ok);
		await webSearch()!("kde", 3);
		assert.match(asked.url, /brave\.com/);

		withKeys({ CONTEXT_API_KEY: "context" });
		await webSearch()!("kde", 3);
		assert.equal(asked.headers.get("authorization"), "Bearer context");

		assert.ok(saveSection("tools", {}).ok);
	});
});
