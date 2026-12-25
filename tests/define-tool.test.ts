import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Type } from "typebox";
import { defineTool } from "../src/agent/define-tool.ts";
import { decodeQuotedValues } from "../src/agent/quoted-values.ts";

const nothing = Type.Object({});

function hangingTool(limitMs?: number) {
	let seen: AbortSignal | undefined;
	const tool = defineTool({
		name: "slow",
		description: "Never answers.",
		parameters: nothing,
		limitMs,
		run: (_input, { signal }) => {
			seen = signal;
			return new Promise<string>(() => {});
		},
	});
	return { tool, signal: () => seen };
}

describe("a tool call", () => {
	it("returns text as it is, and keeps pictures and details apart", async () => {
		const plain = defineTool({ name: "plain", description: "", parameters: nothing, run: () => "dom" });
		assert.deepEqual(await plain.execute("1", {}), { content: [{ type: "text", text: "dom" }], details: "dom" });
		const picture = defineTool({
			name: "picture",
			description: "",
			parameters: nothing,
			run: () => ({ text: "A sign.", images: [{ data: "AAAA", mimeType: "image/png" }] }),
		});
		const { content, details } = await picture.execute("2", {});
		assert.deepEqual(content[1], { type: "image", data: "AAAA", mimeType: "image/png" });
		assert.equal(details, null);
	});

	it("reports progress while it runs", async () => {
		const lines: unknown[] = [];
		const tool = defineTool({
			name: "steps",
			description: "",
			parameters: nothing,
			run: (_input, call) => {
				call.progress("Reading page 2");
				return "done";
			},
		});
		await tool.execute("1", {}, undefined, (update) => lines.push(update.content[0]));
		assert.deepEqual(lines, [{ type: "text", text: "Reading page 2" }]);
	});

	it("stops with the turn, even when the turn was stopped before it began", async () => {
		const turn = new AbortController();
		const running = hangingTool();
		const pending = running.tool.execute("1", {}, turn.signal);
		await Promise.resolve();
		turn.abort();
		await assert.rejects(pending, /slow was stopped/);
		assert.equal(running.signal()?.aborted, true);
		await assert.rejects(hangingTool().tool.execute("2", {}, turn.signal), /slow was stopped/);
	});

	it("gives up at its time limit", async () => {
		await assert.rejects(hangingTool(20).tool.execute("1", {}), /took longer than 20 ms/);
	});

	it("keeps what a tool hands over while it winds down", async () => {
		const turn = new AbortController();
		const tool = defineTool({
			name: "partial",
			description: "",
			parameters: nothing,
			run: (_input, { signal }) =>
				new Promise<string>((resolve) => signal.addEventListener("abort", () => resolve("two of three pages"))),
		});
		const pending = tool.execute("1", {}, turn.signal);
		await Promise.resolve();
		turn.abort();
		assert.equal((await pending).details, "two of three pages");
	});
});

describe("arguments a model sent as quoted JSON", () => {
	const schema = Type.Object({
		hinted: Type.Optional(Type.Boolean()),
		count: Type.Integer(),
		words: Type.Array(Type.String()),
		verdict: Type.Union([Type.Literal("right"), Type.Literal(2), Type.Null()]),
		given: Type.String(),
	});
	const decode = (input: unknown) => decodeQuotedValues(input, schema);

	it("are read as the type the field asks for", () => {
		assert.deepEqual(decode({ hinted: "true", count: "3", words: '["dom","mesto"]', verdict: "2" }), {
			hinted: true,
			count: 3,
			words: ["dom", "mesto"],
			verdict: 2,
		});
		assert.deepEqual(decode({ verdict: "null" }), { verdict: null });
	});

	it("stay as they are when they fit already or cannot fit", () => {
		const input = { given: "true", verdict: "right", count: "three", words: "dom", other: "1" };
		assert.deepEqual(decode(input), input);
		assert.equal(decode("text"), "text");
	});
});
