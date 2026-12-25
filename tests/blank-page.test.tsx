import assert from "node:assert/strict";
import { test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import PageError from "../app/error.tsx";
import NotFound from "../app/not-found.tsx";

test("a page that fails offers another try and a way out", () => {
	const html = renderToStaticMarkup(<PageError reset={() => {}} />);
	assert.match(html, /<button[^>]*>Try again<\/button>/);
	assert.match(html, /<a[^>]*href="\/"[^>]*>Back to Today<\/a>/);
});

test("a wrong address leads back to Today", () => {
	assert.match(renderToStaticMarkup(<NotFound />), /<a[^>]*href="\/"[^>]*>Back to Today<\/a>/);
});
