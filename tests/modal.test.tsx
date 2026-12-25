import "./helpers/scratch-home.ts";
import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import React from "react";
import { FormDialog } from "../components/ui/form-dialog.tsx";
import { Modal } from "../components/ui/modal.tsx";
import { openPage, type BrowserPage } from "./helpers/browser.ts";

let page: BrowserPage | undefined;
afterEach(async () => {
	await page?.close();
	page = undefined;
});

describe("a dialog", () => {
	it("closes on Escape without the screen behind it hearing the key", async () => {
		const heard: string[] = [];
		page = await openPage(
			<Modal label="Words" testid="words" onClose={() => heard.push("dialog")}>
				Words
			</Modal>,
		);
		page.document.defaultView!.addEventListener("keydown", () => heard.push("screen"));
		await page.press('[data-testid="words"]', "Escape");
		await page.press('[data-testid="words"]', "1");
		assert.deepEqual(heard, ["dialog"]);
	});

	it("closes one layer at a time when another dialog is open on top", async () => {
		const closed: string[] = [];
		page = await openPage(
			<Modal label="Settings" testid="settings" onClose={() => closed.push("settings")}>
				<Modal label="Delete" testid="delete" onClose={() => closed.push("delete")}>
					Sure?
				</Modal>
			</Modal>,
		);
		await page.press('[data-testid="delete"]', "Escape");
		assert.deepEqual(closed, ["delete"]);
	});

	it("leaves Escape to an accent the keyboard is still composing", async () => {
		let closed = false;
		page = await openPage(
			<Modal label="Words" testid="words" onClose={() => (closed = true)}>
				Words
			</Modal>,
		);
		await page.press('[data-testid="words"]', "Escape", { isComposing: true });
		assert.equal(closed, false);
	});
});

describe("a form dialog", () => {
	it("names itself by its title and keeps errors above the actions", async () => {
		page = await openPage(
			<FormDialog
				title="Add a phrase"
				testid="add"
				onClose={() => {}}
				status="Not saved."
				actions={<button>Save</button>}
			>
				Fields
			</FormDialog>,
		);
		const title = page.document.getElementById(page.find('[role="dialog"]').getAttribute("aria-labelledby")!);
		assert.equal(title?.textContent, "Add a phrase");
		assert.equal(page.find('[data-testid="add-footer"]').textContent, "Not saved.Save");
	});
});
