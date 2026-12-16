"use client";

const PAGE_LABELS: ReadonlyArray<readonly [prefix: string, label: string]> = [
	["/grammar", "Grammar"],
	["/words/check", "Word check"],
	["/words", "Words"],
	["/mistakes", "Mistakes"],
	["/curriculum", "Path"],
	["/progress", "Progress"],
	["/notes", "Notes"],
	["/milestones", "Milestones"],
	["/write", "Writing"],
	["/sources", "Sources"],
	["/log", "Log"],
	["/tasks", "Tasks"],
];

export function voicePageLabel(pathname: string | null | undefined): string | null {
	if (!pathname) return null;
	if (pathname === "/") return "Today";
	for (const [prefix, label] of PAGE_LABELS) {
		if (pathname === prefix || pathname.startsWith(`${prefix}/`)) return label;
	}
	return null;
}

const MAX_SNIPPET_CHARS = 240;

export function captureScreenContext(pathname: string | null | undefined): string | undefined {
	const page = voicePageLabel(pathname);
	if (!page || typeof document === "undefined") return undefined;

	const parts: string[] = [`Page: ${page} (${pathname})`];
	const main = document.querySelector("main");
	const heading = main?.querySelector("h1")?.textContent?.replace(/\s+/g, " ").trim();
	if (heading && heading.toLowerCase() !== page.toLowerCase()) {
		parts.push(`Heading: ${heading.slice(0, 100)}`);
	}

	const selection = window.getSelection?.()?.toString().replace(/\s+/g, " ").trim();
	if (selection && selection.length >= 2) {
		parts.push(`Highlighted: "${selection.slice(0, 140)}"`);
	} else if (main) {
		const focused =
			main.querySelector('[aria-selected="true"], [aria-pressed="true"], [data-active="true"]') ??
			main.querySelector("h2");
		const snippet = focused?.textContent?.replace(/\s+/g, " ").trim();
		if (snippet && snippet.length >= 2) {
			parts.push(`Focused: ${snippet.slice(0, MAX_SNIPPET_CHARS)}`);
		}
	}

	return parts.join(" — ").slice(0, 380);
}
