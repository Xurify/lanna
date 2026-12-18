import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { after, describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { AspectExplain, GrammarExplain } from "../components/lesson/grammar-explain.tsx";
import type { LessonExplain } from "../src/core/lesson.ts";
import { patchGlobals } from "./helpers/globals.ts";

const restoreGlobals = patchGlobals({ React });
after(() => restoreGlobals());

/** The explanations as curriculum/slovak/mixups.json holds them (the shipped data). */
const families = (
	JSON.parse(fs.readFileSync("curriculum/slovak/mixups.json", "utf-8")) as {
		families: Array<{ id: string; explain?: LessonExplain }>;
	}
).families;
const aspect = families.find((f) => f.id === "aspect")!.explain!;
const thisThat = families.find((f) => f.id === "this-vs-that")!.explain!;

describe("the grammar explanation under a missed twin (one contrast, never a lesson)", () => {
	it("shows the two sentences with the form in bold", () => {
		const html = renderToStaticMarkup(<GrammarExplain explain={aspect} />);
		assert.ok(html.includes('data-testid="explain-contrast"'));
		assert.ok(html.includes(`>${aspect.contrast.first.form}</b>`), "the imperfective form is bold in its sentence");
		assert.ok(html.includes(`>${aspect.contrast.second.form}</b>`), "the perfective form is bold in its sentence");
	});

	it("leaves the note, drawing, points, tables and trap to the grammar page", () => {
		for (const explain of [aspect, thisThat]) {
			const html = renderToStaticMarkup(<GrammarExplain explain={explain} />);
			assert.equal(html.includes(explain.contrast.note), false);
			assert.equal(html.includes(explain.trap), false);
			assert.equal(html.includes("<svg"), false);
			assert.equal(html.includes("<table"), false);
			assert.equal(html.includes("<ol"), false);
		}
	});

	it("links only to an allowlisted slovak.wiki page or section", () => {
		const html = renderToStaticMarkup(<GrammarExplain explain={aspect} />);
		assert.ok(html.includes('href="https://www.slovak.wiki/grammar/aspect#contrasts"'));
		assert.ok(html.includes('rel="noopener noreferrer"'));
		const other = renderToStaticMarkup(<GrammarExplain explain={{ ...aspect, wiki: "https://example.com/aspect" }} />);
		assert.equal(other.includes("href="), false, "a link off the allowlist is not rendered");
	});
});

describe("the aspect sketch under a missed twin (the drawing, the forms, one example each)", () => {
	const sketch = {
		imperfective: { lemma: "čítať", past: "čítal", future: "budem čítať" },
		perfective: { lemma: "prečítať", past: "prečítal", future: "prečítam" },
	};

	it("draws an open line for the imperfective and a line ending in a dot for the perfective", () => {
		const html = renderToStaticMarkup(<AspectExplain sketch={sketch} />);
		assert.ok(html.includes("goes on, or repeats") && html.includes("done once, as a whole"));
		assert.equal((html.match(/<svg/g) ?? []).length, 2);
		assert.ok(html.includes("<circle"), "the perfective line ends at a result");
		assert.ok(html.includes("budem čítať") && html.includes("prečítam"), "both futures sit side by side");
		assert.ok(!html.includes("e.g."), "no example row without an example");
	});

	it("shows the pair's own example under each verb, with no grammar link", () => {
		const html = renderToStaticMarkup(
			<AspectExplain
				sketch={{
					imperfective: {
						...sketch.imperfective,
						example: { sk: "Čítam knihu.", en: "I'm reading a book.", form: "Čítam" },
					},
					perfective: {
						...sketch.perfective,
						example: { sk: "Prečítam knihu.", en: "I'll read the book through.", form: "Prečítam" },
					},
				}}
			/>,
		);
		assert.ok(html.includes("e.g."));
		assert.ok(html.indexOf(">Čítam</b>") < html.indexOf(">Prečítam</b>"));
		assert.ok(!html.includes("href="), "the link belongs to the family's own explanation");
	});

	it("puts each contrast sentence under its own verb when the pair is the one the contrast is about", () => {
		const html = renderToStaticMarkup(<AspectExplain sketch={sketch} explain={aspect} />);
		const first = html.indexOf(`>${aspect.contrast.first.form}</b>`);
		const second = html.indexOf(`>${aspect.contrast.second.form}</b>`);
		assert.ok(first > 0 && second > first, "imperfective example first, perfective second");
		assert.ok(html.includes(aspect.wiki!), "the grammar page link stays");
	});
});
