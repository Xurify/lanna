import assert from "node:assert/strict";
import { test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { Button, ButtonLink } from "@/components/ui/button";

test("a Button puts its text in one cap-center label beside the icon", () => {
	const html = renderToStaticMarkup(
		<Button>
			<svg />
			Delete {2} chats
		</Button>,
	);
	assert.match(html, /<svg><\/svg><span data-slot="label" class="cap-center">Delete 2 chats<\/span>/);
});

test("a Button leaves element children alone, and a ButtonLink labels its text", () => {
	assert.doesNotMatch(
		renderToStaticMarkup(
			<Button>
				<span>Kept</span>
			</Button>,
		),
		/cap-center/,
	);
	assert.match(
		renderToStaticMarkup(<ButtonLink href="https://example.com">Home</ButtonLink>),
		/<a href="https:\/\/example.com"[^>]*><span data-slot="label" class="cap-center">Home<\/span><\/a>/,
	);
});
