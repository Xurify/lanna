import type { SearchEngineId, SearchHit, SearchProvider, SearchStatus } from "../core/search.ts";
import { keyValue } from "./keys.ts";
import { effectiveSettings } from "./stores.ts";

type FetchLike = (input: string, init: RequestInit) => Promise<Response>;

// Tavily search: POST https://api.tavily.com/search with Bearer auth in the Authorization header.
// Tavily errors come as {detail: {error}}; the api_key-in-body form is retired.
export function tavilyProvider(apiKey: string, fetchFn: FetchLike = fetch): SearchProvider {
	return {
		id: "tavily",
		async search(query: string, count: number): Promise<SearchHit[]> {
			const resp = await fetchFn("https://api.tavily.com/search", {
				method: "POST",
				headers: {
					"content-type": "application/json",
					authorization: `Bearer ${apiKey}`,
				},
				body: JSON.stringify({ query, max_results: Math.min(count, 20) }),
				signal: AbortSignal.timeout(30_000),
			});
			if (!resp.ok) {
				const body = await resp.text();
				// The search API error body is {detail: {error: "..."}}.
				let detail = body.slice(0, 200);
				try {
					const parsed = JSON.parse(body) as { detail?: { error?: string } };
					if (parsed.detail?.error) detail = parsed.detail.error.slice(0, 200);
				} catch {}
				throw new Error(`Tavily search API ${resp.status}: ${detail}`);
			}
			const data = (await resp.json()) as {
				results?: Array<{ title?: string; url?: string; content?: string }>;
			};
			return (data.results ?? [])
				.filter((r) => typeof r.url === "string" && r.url)
				.map((r) => ({
					title: r.title ?? r.url ?? "",
					url: r.url ?? "",
					snippet: (r.content ?? "").replace(/\n/g, " ").slice(0, 500),
				}));
		},
	};
}

// Brave search: GET https://api.search.brave.com/res/v1/web/search with the key in the X-Subscription-Token header.
// Brave caps count at 20.
export function braveProvider(apiKey: string, fetchFn: FetchLike = fetch): SearchProvider {
	return {
		id: "brave",
		async search(query: string, count: number): Promise<SearchHit[]> {
			const url = new URL("https://api.search.brave.com/res/v1/web/search");
			url.searchParams.set("q", query);
			url.searchParams.set("count", String(Math.min(count, 20)));
			const resp = await fetchFn(url.toString(), {
				headers: {
					accept: "application/json",
					"x-subscription-token": apiKey,
				},
				signal: AbortSignal.timeout(30_000),
			});
			if (!resp.ok) {
				const body = await resp.text();
				throw new Error(`Brave search API ${resp.status}: ${body.slice(0, 200)}`);
			}
			const data = (await resp.json()) as {
				web?: { results?: Array<{ title?: string; url?: string; description?: string }> };
			};
			return (data.web?.results ?? [])
				.filter((r) => typeof r.url === "string" && r.url)
				.map((r) => ({
					title: r.title ?? r.url ?? "",
					url: r.url ?? "",
					snippet: (r.description ?? "").replace(/\n/g, " ").slice(0, 500),
				}));
		},
	};
}

// Context search: POST https://api.context.dev/v1/web/search with Bearer auth and numResults in the JSON body.
export function contextProvider(apiKey: string, fetchFn: FetchLike = fetch): SearchProvider {
	return {
		id: "context",
		async search(query: string, count: number): Promise<SearchHit[]> {
			const resp = await fetchFn("https://api.context.dev/v1/web/search", {
				method: "POST",
				headers: {
					"content-type": "application/json",
					authorization: `Bearer ${apiKey}`,
				},
				body: JSON.stringify({ query, numResults: Math.max(1, Math.min(count, 20)) }),
				signal: AbortSignal.timeout(30_000),
			});
			if (!resp.ok) {
				const body = await resp.text();
				let detail = body.slice(0, 200);
				try {
					const parsed = JSON.parse(body) as { message?: string; error?: string; error_code?: string };
					if (parsed.message) detail = parsed.message.slice(0, 200);
					else if (parsed.error) detail = parsed.error.slice(0, 200);
				} catch {}
				throw new Error(`Context search API ${resp.status}: ${detail}`);
			}
			const data = (await resp.json()) as {
				results?: Array<{
					title?: string;
					url?: string;
					description?: string;
					highlights?: string[] | { highlights?: string[] };
				}>;
			};
			return (data.results ?? [])
				.filter((r) => typeof r.url === "string" && r.url)
				.map((r) => {
					const highlightText = Array.isArray(r.highlights)
						? r.highlights.join(" ")
						: Array.isArray(r.highlights?.highlights)
							? r.highlights.highlights.join(" ")
							: "";
					return {
						title: r.title ?? r.url ?? "",
						url: r.url ?? "",
						snippet: (r.description?.trim() || highlightText || "").replace(/\s+/g, " ").slice(0, 500),
					};
				});
		},
	};
}

const ENGINE_ORDER: ReadonlyArray<{ id: SearchEngineId; label: string; envVar: string }> = [
	{ id: "context", label: "Context", envVar: "CONTEXT_API_KEY" },
	{ id: "tavily", label: "Tavily", envVar: "TAVILY_API_KEY" },
	{ id: "brave", label: "Brave", envVar: "BRAVE_API_KEY" },
];

function engineKey(id: SearchEngineId): string | null {
	const envVar = ENGINE_ORDER.find((e) => e.id === id)?.envVar;
	const value = envVar ? keyValue(envVar) : undefined;
	return value ? value : null;
}

export function resolveSearchEngineFor(
	pinned: SearchEngineId | undefined,
	keys: Partial<Record<SearchEngineId, string | undefined>>,
): SearchStatus & { key: string | null } {
	const pinnedKey = pinned ? (keys[pinned] ?? null) : null;
	if (pinned) {
		const entry = ENGINE_ORDER.find((e) => e.id === pinned);
		if (!pinnedKey) {
			return {
				available: false,
				engine: null,
				reason: `${entry?.label ?? pinned} is chosen, but its API key is missing. Add ${entry ? `a ${entry.label} key` : "its key"} in API keys.`,
				key: null,
			};
		}
		return { available: true, engine: pinned, reason: `${entry?.label ?? pinned}, chosen by you.`, key: pinnedKey };
	}
	for (const { id, label } of ENGINE_ORDER) {
		const key = keys[id] ?? null;
		if (key) return { available: true, engine: id, reason: `${label}, picked automatically.`, key };
	}
	return {
		available: false,
		engine: null,
		reason: "No search engine yet. Add a Context, Tavily or Brave key in API keys.",
		key: null,
	};
}

export function searchStatus(): SearchStatus {
	const { available, engine, reason } = resolveSearchEngineFor(effectiveSettings().agent.search?.engine, {
		context: engineKey("context") ?? undefined,
		tavily: engineKey("tavily") ?? undefined,
		brave: engineKey("brave") ?? undefined,
	});
	return { available, engine, reason };
}

export function searchProvider(): SearchProvider | null {
	const resolved = resolveSearchEngineFor(effectiveSettings().agent.search?.engine, {
		context: engineKey("context") ?? undefined,
		tavily: engineKey("tavily") ?? undefined,
		brave: engineKey("brave") ?? undefined,
	});
	if (!resolved.available || !resolved.key) return null;
	if (resolved.engine === "context") return contextProvider(resolved.key);
	if (resolved.engine === "tavily") return tavilyProvider(resolved.key);
	return braveProvider(resolved.key);
}
