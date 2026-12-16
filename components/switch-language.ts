"use client";

export async function switchLanguage(id: string, english: string, to = "/"): Promise<void> {
	const res = await fetch("/api/profile", {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: JSON.stringify({ active: id }),
	});
	if (!res.ok) {
		const body = (await res.json().catch(() => null)) as { message?: string } | null;
		throw new Error(body?.message ?? `Couldn't switch to ${english}. Try again.`);
	}
	window.location.assign(to);
}

const SAME_IN_EVERY_LANGUAGE = new Set([
	"/",
	"/review",
	"/listen",
	"/read",
	"/speak",
	"/phonology",
	"/watch",
	"/words",
	"/grammar",
	"/speed",
	"/progress",
	"/milestones",
	"/mistakes",
	"/curriculum",
	"/map",
	"/tasks",
	"/log",
	"/notes",
]);

export function landingAfterSwitch(pathname: string): string {
	return SAME_IN_EVERY_LANGUAGE.has(pathname) ? pathname : "/";
}

export async function addLanguage(id: string, slot?: "strong" | "cheap" | "dictionary"): Promise<void> {
	const res = await fetch("/api/languages", {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: JSON.stringify({ action: "add", id, ...(slot ? { slot } : {}) }),
	});
	if (!res.ok) {
		const body = (await res.json().catch(() => null)) as { message?: string } | null;
		throw new Error(body?.message ?? "Couldn't start adding the language. Try again.");
	}
}
