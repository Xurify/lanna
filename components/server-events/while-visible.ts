type Page = EventTarget & { readonly visibilityState: DocumentVisibilityState };

const HIDDEN_FOR_MS = 15_000;
const JUST_RAN_MS = 1_000;

interface ConnectOptions {
	page?: Page;
	view?: EventTarget;
	hiddenForMs?: number;
}

export function connectWhileVisible(connect: () => () => void, options: ConnectOptions = {}): () => void {
	const { page = document, view = window, hiddenForMs = HIDDEN_FOR_MS } = options;
	let disconnect: (() => void) | null = null;
	let leaving: ReturnType<typeof setTimeout> | undefined;

	const open = () => {
		clearTimeout(leaving);
		if (page.visibilityState !== "hidden") disconnect ??= connect();
	};
	const close = () => {
		clearTimeout(leaving);
		disconnect?.();
		disconnect = null;
	};
	const onVisibility = () => {
		open();
		if (page.visibilityState === "hidden") leaving = setTimeout(close, hiddenForMs);
	};

	open();
	page.addEventListener("visibilitychange", onVisibility);
	view.addEventListener("pagehide", close);
	view.addEventListener("pageshow", open);
	return () => {
		page.removeEventListener("visibilitychange", onVisibility);
		view.removeEventListener("pagehide", close);
		view.removeEventListener("pageshow", open);
		close();
	};
}

export function repeatWhileVisible(run: () => void, everyMs: number, page: Page = document): () => void {
	let lastRun = Date.now();
	let next: ReturnType<typeof setTimeout> | undefined;

	const plan = () => {
		clearTimeout(next);
		if (page.visibilityState !== "hidden") next = setTimeout(runNow, everyMs);
	};
	const runNow = () => {
		lastRun = Date.now();
		run();
		plan();
	};
	const onVisibility = () => {
		if (page.visibilityState !== "hidden" && Date.now() - lastRun >= JUST_RAN_MS) runNow();
		else plan();
	};

	plan();
	page.addEventListener("visibilitychange", onVisibility);
	return () => {
		clearTimeout(next);
		page.removeEventListener("visibilitychange", onVisibility);
	};
}
