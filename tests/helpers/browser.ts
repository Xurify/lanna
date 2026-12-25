import React, { act, type ReactNode } from "react";
import { parseHTML } from "linkedom";
import { createRoot } from "react-dom/client";
import { patchGlobals } from "./globals.ts";

const RECT = { top: 400, bottom: 432, left: 48, right: 80, width: 32, height: 32, x: 48, y: 400 };

export interface BrowserPage {
	document: Document;
	find: (selector: string) => HTMLElement;
	missing: (selector: string) => boolean;
	click: (selector: string) => Promise<void>;
	press: (selector: string, key: string, extra?: Record<string, unknown>) => Promise<void>;
	close: () => Promise<void>;
}

export async function openPage(content: ReactNode): Promise<BrowserPage> {
	const { window, document } = parseHTML("<!doctype html><html><body><div id='page'></div></body></html>");
	Object.assign(window, {
		innerWidth: 390,
		innerHeight: 844,
		matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
	});
	const element = window.HTMLElement.prototype as unknown as HTMLElement;
	element.getBoundingClientRect = () => RECT as DOMRect;
	element.focus ??= () => {};
	const names = ["Element", "HTMLElement", "HTMLInputElement", "HTMLTextAreaElement", "Node", "CustomEvent", "Event"];
	const restore = patchGlobals({
		window,
		document,
		React,
		...Object.fromEntries(names.map((name) => [name, (window as unknown as Record<string, unknown>)[name]])),
		requestAnimationFrame: (callback: FrameRequestCallback) => setTimeout(() => callback(performance.now()), 0),
		cancelAnimationFrame: (id: number) => clearTimeout(id),
		IS_REACT_ACT_ENVIRONMENT: true,
	});
	const root = createRoot(document.getElementById("page")!);
	await act(async () => root.render(content));
	const find = (selector: string) => {
		const found = document.querySelector<HTMLElement>(selector);
		if (!found) throw new Error(`Nothing on the page matches ${selector}`);
		return found;
	};
	const send = (selector: string, event: Event) => act(async () => void find(selector).dispatchEvent(event));
	return {
		document,
		find,
		missing: (selector) => document.querySelector(selector) === null,
		click: (selector) => send(selector, new window.Event("click", { bubbles: true, cancelable: true })),
		press: (selector, key, extra = {}) =>
			send(
				selector,
				Object.assign(new window.Event("keydown", { bubbles: true, cancelable: true }), { key, ...extra }),
			),
		close: async () => {
			await act(async () => root.unmount());
			restore();
		},
	};
}
