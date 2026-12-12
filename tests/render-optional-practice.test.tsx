import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { CatchNextAction } from "@/components/catch/catch-player";
import { SpeakHome } from "@/components/speak/speak-home";

describe("Optional practice", () => {
	const live = { enabled: false, options: [], missing: "key" as const };
	it("leads with solo practice without scoring and keeps other modes reachable", () => {
		const html = renderToStaticMarkup(<SpeakHome live={live} />);
		assert.match(html, /href="\/speak\/self-talk".*<details[^>]*>.*More ways to practice.*href="\/speak\/tutor"/);
		assert.doesNotMatch(html, /<details[^>]* open/);
		assert.equal(html.match(/href="\/speak\/self-talk"/g)?.length, 1);
		for (const way of ["live", "freestyle", "islands"]) assert.ok(html.includes(`href="/speak/${way}"`));
	});

	it("opens the chapter scene directly and keeps the full tutor picker", () => {
		const scene = { id: "cafe", title: "At the café", task: "Place an order." };
		const html = renderToStaticMarkup(<SpeakHome live={live} chapterScene={scene} />);
		assert.match(html, /href="\/speak\/tutor\?scene=cafe".*At the café.*Place an order.*<details.*All tutor scenes/);
		assert.match(html, /href="\/speak\/self-talk"/);
	});

	it("links empty Catch to Review and reserves retry for failures", () => {
		const action = (retryable: boolean) =>
			renderToStaticMarkup(<CatchNextAction retryable={retryable} onRetry={() => {}} />);
		assert.match(action(false), /href="\/review"/);
		assert.doesNotMatch(action(false), /Try again/);
		assert.match(action(true), /<button.*Try again/);
	});
});
