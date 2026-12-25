import "./helpers/scratch-home.ts";
import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import React, { useRef, useState } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ChatAttachMenu } from "../components/chat-attach-menu.tsx";
import { ChatDraft } from "../components/chat-draft.tsx";
import { DraftImageChips } from "../components/chat-image-button.tsx";
import { Composer } from "../components/chat/composer.tsx";
import type { ChatDictation } from "../components/chat/use-chat-dictation.ts";
import { Markdown } from "../components/markdown.tsx";
import { ConfirmDialog } from "../components/ui/confirm-dialog.tsx";
import { splitDraft } from "../src/core/index.ts";
import { drawDiagram } from "../lib/draw-diagram.ts";
import { chatAsking, startChat } from "../lib/start-chat.ts";
import { openPage, type BrowserPage } from "./helpers/browser.ts";
import { patchGlobals } from "./helpers/globals.ts";

const silent = { active: false, state: "idle", cancel() {}, finish: async () => true } as unknown as ChatDictation;

let page: BrowserPage | undefined;
afterEach(async () => {
	await page?.close();
	page = undefined;
});

describe("the tutor's Markdown", () => {
	const html = (text: string) => renderToStaticMarkup(<Markdown>{text}</Markdown>);

	it("keeps the line breaks the tutor typed, but leaves code and tables alone", () => {
		assert.match(html("ten muž\ntá žena"), /ten muž<br\/>\s*tá žena/);
		assert.doesNotMatch(html("```\nten\ntá\n```"), /<br/);
		assert.match(html("| a | b |\n|---|---|\n| ten | tá |"), /<table/);
	});

	it("shows a callout as a quote without its marker", () => {
		const quote = html("> [!TIP]\n> Look at the ending.");
		assert.match(quote, /<blockquote[^>]*>.*Look at the ending\./s);
		assert.doesNotMatch(quote, /\[!TIP\]/);
	});

	it("never lets a drawing or a diagram carry a script", () => {
		const drawing = '```svg\n<svg viewBox="0 0 10 10"><script>alert(1)</script><path d="M0 0L9 9"/></svg>\n```';
		assert.doesNotMatch(html(drawing), /<script|alert\(1\)/);
		assert.doesNotMatch(drawDiagram('graph TD\nA["<img src=x onerror=alert(1)>"]-->B')?.svg ?? "", /<img|onerror=/);
	});
});

describe("the composer", () => {
	function Writing({ busy = false }) {
		const [text, setText] = useState("");
		const inputRef = useRef<HTMLTextAreaElement>(null);
		return (
			<Composer
				busy={busy}
				messages={[]}
				draft={splitDraft(text)}
				onDraft={setText}
				inputRef={inputRef}
				dictation={silent}
				canSend={text !== ""}
				onSend={() => {}}
				onStop={() => {}}
			/>
		);
	}

	it("offers Stop only while the tutor writes and nothing is typed", () => {
		assert.match(renderToStaticMarkup(<Writing busy />), /aria-label="Stop"/);
		const idle = renderToStaticMarkup(<Writing />);
		assert.match(idle, /aria-label="Send" disabled=""/);
		assert.match(idle, /placeholder="Ask something else"/);
	});
});

describe("adding files to a message", () => {
	it("offers an image or a PDF, and closes on Escape", async () => {
		page = await openPage(<ChatAttachMenu onPdfAttached={() => {}} onImageAttached={() => {}} />);
		assert.ok(page.missing('[data-testid="chat-attach-menu"]'));
		await page.click('[aria-label="Add attachment"]');
		assert.ok(page.find('[aria-label="Add image"]') && page.find('[aria-label="Add PDF"]'));
		await page.press('[data-testid="chat-attach-menu"]', "Escape");
		assert.ok(page.missing('[data-testid="chat-attach-menu"]'));
	});

	it("opens an attached image full size, and removes it", async () => {
		const removed: string[] = [];
		const image = { path: "/data/sources/image-abc123.png", name: "board.png" };
		page = await openPage(<DraftImageChips images={[image]} onRemove={({ name }) => removed.push(name)} />);
		await page.click('[aria-label="View board.png"]');
		const shown = page.find('[role="dialog"] img').getAttribute("src");
		assert.equal(shown, "/api/learner-images?file=image-abc123.png");
		await page.click('[role="dialog"] [aria-label="Close"]');
		assert.ok(page.missing('[role="dialog"]'));
		await page.click('[aria-label="Remove board.png"]');
		assert.deepEqual(removed, ["board.png"]);
	});
});

describe("a new chat", () => {
	const draft = (extra = {}) =>
		renderToStaticMarkup(
			<ChatDraft busy={false} text="" onChange={() => {}} onSend={() => {}} language="Slovak" {...extra} />,
		);

	it("names the language and suggests a start", () => {
		assert.match(draft(), /A Slovak word you keep forgetting/);
		assert.match(draft(), /Try one of these/);
	});

	it("puts the learner's own weak topics and last chats first", () => {
		const own = draft({
			weakTopics: [{ title: "Accusative", accuracy: 0.42 }],
			recent: [{ id: "chat_1", title: "This and that", updatedAt: "2026-12-24T10:00:00.000Z" }],
		});
		assert.match(own, /Accusative.*42% right.*href="\/chat\/chat_1".*This and that/s);
		assert.doesNotMatch(own, /Try one of these/);
	});

	it("starts with the question as its title and opens on it", async () => {
		const requests: unknown[] = [];
		const restore = patchGlobals({
			fetch: async (_address: string, init: RequestInit) => {
				requests.push(JSON.parse(String(init.body)));
				return Response.json({ id: "chat_9", title: "Čo je pád?" });
			},
		});
		const chat = await startChat("Čo je pád?", "practice").finally(restore);
		assert.deepEqual(requests, [{ title: "Čo je pád?", kind: "practice" }]);
		assert.equal(chatAsking(chat.id, "Čo je pád?"), `/chat/chat_9?prompt=${encodeURIComponent("Čo je pád?")}`);
	});

	it("passes on the server's reason when it cannot start", async () => {
		const restore = patchGlobals({
			fetch: async () => Response.json({ message: "The disk is full." }, { status: 500 }),
		});
		await assert.rejects(startChat("Ahoj").finally(restore), /The disk is full\./);
	});
});

describe("a confirmation", () => {
	it("starts on the safe choice, and Escape means no", async () => {
		const chosen: string[] = [];
		page = await openPage(
			<ConfirmDialog
				testId="stop-answer"
				title="Stop?"
				confirm="Stop"
				onCancel={() => chosen.push("cancel")}
				onConfirm={() => chosen.push("confirm")}
			>
				It stays in the chat.
			</ConfirmDialog>,
		);
		assert.equal(page.find("[data-first-focus]").textContent, "Cancel");
		await page.press('[role="alertdialog"]', "Escape");
		await page.click('[data-testid="stop-answer-confirm"]');
		assert.deepEqual(chosen, ["cancel", "confirm"]);
	});
});
