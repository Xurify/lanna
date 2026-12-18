import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { after, describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { GrammarExplain } from "../components/lesson/grammar-explain.tsx";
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
