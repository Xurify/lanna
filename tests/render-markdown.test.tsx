import React from "react";
import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { MessageResponse } from "../components/ai-elements/message.tsx";
import { patchGlobals } from "./helpers/globals.ts";

const restoreGlobals = patchGlobals({ React });
after(() => restoreGlobals());

function render(markdown: string): string {
	return renderToStaticMarkup(<MessageResponse mode="static">{markdown}</MessageResponse>);
}

describe("markdown rendering contracts", () => {
	it("turns single newlines into breaks in prose but leaves code blocks, lists, and tables intact", () => {
		assert.match(render("line one\nline two"), /<br\s*\/?>/);
		const codeHtml = render("```js\nline one\nline two\n```");
		assert.ok(codeHtml.includes("code-block") && !codeHtml.includes("<br"));
		const listHtml = render("- alpha\n- beta");
		assert.equal((listHtml.match(/data-streamdown="list-item"/g) ?? []).length, 2);
		assert.ok(!listHtml.includes("<br"));
		assert.ok(render("| a | b |\n|---|---|\n| 1 | 2 |").includes("<table"));
	});

	it("renders bold as a real <strong> inside .lanna-prose and keeps <em> for italics", () => {
		const boldHtml = render("plain **bold** plain");
		assert.ok(boldHtml.includes('<strong data-streamdown="strong">bold</strong>'));
		assert.ok(boldHtml.includes("lanna-prose"));
		assert.ok(!boldHtml.includes('class="font-semibold"'));
		assert.ok(render("plain *emph* plain").includes("<em>"));
	});
});
