import React from "react";
import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { MessageResponse } from "../components/ai-elements/message.tsx";
import { ThinkingBlock, setAllUserThinkingOpen } from "@/components/thinking-block";
import { chartSize } from "../components/session-overlay.tsx";
import { codeSource, parseAlertMarker } from "../components/md-blocks.tsx";
import { patchGlobals } from "./helpers/globals.ts";

const restoreGlobals = patchGlobals({ React });
after(() => restoreGlobals());

function render(markdown: string): string {
	return renderToStaticMarkup(<MessageResponse mode="static">{markdown}</MessageResponse>);
}

describe("md-blocks pure helpers", () => {
	it("extracts fence source from string and element-wrapped children", () => {
		assert.equal(codeSource("const x = 1;"), "const x = 1;");
		assert.equal(codeSource(<span>const x = 1;</span>), "const x = 1;");
	});

	it("reads SVG viewBox dimensions with a fallback for missing boxes", () => {
		assert.deepEqual(chartSize('<svg viewBox="0 0 900 700" xmlns="..."></svg>'), { w: 900, h: 700 });
		assert.deepEqual(chartSize("<svg></svg>"), { w: 600, h: 400 });
	});

	it("ignores non-paragraph openers and marker-less text in parseAlertMarker", () => {
		assert.equal(parseAlertMarker("just text"), null);
		assert.equal(parseAlertMarker(null), null);
		const element = { type: "em", props: { children: "x" } } as never;
		assert.equal(parseAlertMarker(element), null);
	});
});

describe("md-blocks callout marker stripping and ThinkingBlock global sync", () => {
	it("strips GitHub alert markers from rendered callouts while keeping plain blockquotes untouched", () => {
		for (const kind of ["NOTE", "TIP", "IMPORTANT", "WARNING", "CAUTION"]) {
			const html = render(`> [!${kind}]\n> Load-bearing words.`);
			assert.ok(html.includes(`data-alert-kind="${kind.toLowerCase()}"`));
			assert.ok(!html.includes(`[!${kind}]`));
		}
		const standalone = render("> [!IMPORTANT]\n>\n> The payoff lands here.");
		assert.match(standalone, /The payoff lands here\./);
		assert.ok(!standalone.includes("[!IMPORTANT]"));
		assert.ok(!render("> Just an ordinary quote.").includes('data-testid="md-callout"'));
	});

	it("syncs ThinkingBlock open state across mounts via setAllUserThinkingOpen", () => {
		setAllUserThinkingOpen(false);
		const collapsed = renderToStaticMarkup(<ThinkingBlock text="synced" defaultOpen />);
		assert.match(collapsed, /aria-expanded="false"/);
		assert.ok(!collapsed.includes(">synced<"));
		setAllUserThinkingOpen(true);
		const reopened = renderToStaticMarkup(<ThinkingBlock text="synced" />);
		assert.match(reopened, /aria-expanded="true"/);
	});
});

describe("md-blocks svg drawing sanitization", () => {
	it("strips script tags from inline SVG drawings and handles invalid or stepped figures", () => {
		const html = render(
			'Near and far.\n\n```svg\n<svg viewBox="0 0 320 120"><title>near and far</title><text x="16" y="40" style="fill:var(--ink)">táto kniha</text><script>alert(1)</script></svg>\n```',
		);
		assert.ok(html.includes('data-testid="md-sketch"'));
		assert.ok(!html.includes('data-streamdown="code-block"'));
		assert.ok(!html.includes("alert(1)"));

		assert.ok(render("```svg\n<svg><text>no size</text></svg>\n```").includes('data-testid="md-sketch-failed"'));

		const stepped = render(
			'```svg\n<svg viewBox="0 0 100 60"><g data-step="1" data-caption="Near"><circle cx="5" cy="5" r="2"/></g><g data-step="2" data-caption="Far"><circle cx="50" cy="5" r="2"/></g></svg>\n```',
		);
		assert.match(stepped, /Step 1 of 2/);
		assert.match(stepped, /g\[data-step="2"\]\{opacity:0\}/);
	});
});
