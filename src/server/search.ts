import type { WebSearch } from "../agent/web/tools.ts";
import type { SearchEngineId } from "../core/settings.ts";
import { readSettings } from "../store/settings.ts";
import { keyValue } from "./keys.ts";

interface SearchService {
	id: SearchEngineId;
	name: string;
	keyId: string;
	request(key: string, query: string, count: number): Request;
	hits(reply: any): Array<{ title?: string; url?: string; text?: string }> | undefined;
}

const ANSWER_LIMIT_MS = 30_000;
const LONGEST_SNIPPET = 500;
const LONGEST_ERROR = 200;
// Brave refuses more than 20 results; the others allow at least that many.
const MOST_RESULTS = 20;

function post(url: string, key: string, body: object): Request {
	return new Request(url, {
		method: "POST",
		headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
		body: JSON.stringify(body),
	});
}

// docs.context.dev, docs.tavily.com and api-dashboard.search.brave.com describe these requests and replies.
const SERVICES: readonly SearchService[] = [
	{
		id: "context",
		name: "Context",
		keyId: "CONTEXT_API_KEY",
		request: (key, query, numResults) =>
			post("https://api.context.dev/v1/web/search", key, { query, numResults: Math.max(1, numResults) }),
		hits: (reply) =>
			reply.results?.map((hit: any) => ({
				...hit,
				text: hit.description?.trim() || [hit.highlights?.highlights ?? hit.highlights ?? []].flat().join(" "),
			})),
	},
	{
		id: "tavily",
		name: "Tavily",
		keyId: "TAVILY_API_KEY",
		request: (key, query, max_results) => post("https://api.tavily.com/search", key, { query, max_results }),
		hits: (reply) => reply.results?.map((hit: any) => ({ ...hit, text: hit.content })),
	},
	{
		id: "brave",
		name: "Brave",
		keyId: "BRAVE_API_KEY",
		request: (key, query, count) =>
			new Request(
				`https://api.search.brave.com/res/v1/web/search?${new URLSearchParams({ q: query, count: String(count) })}`,
				{ headers: { accept: "application/json", "x-subscription-token": key } },
			),
		hits: (reply) => reply.web?.results?.map((hit: any) => ({ ...hit, text: hit.description })),
	},
];

function problemIn(body: string): string {
	try {
		const { detail, message, error } = JSON.parse(body);
		return String(detail?.error ?? message ?? error ?? body).slice(0, LONGEST_ERROR);
	} catch {
		return body.slice(0, LONGEST_ERROR);
	}
}

function searchWith(service: SearchService, key: string): WebSearch {
	return async (query, count) => {
		const response = await fetch(service.request(key, query, Math.min(count, MOST_RESULTS)), {
			signal: AbortSignal.timeout(ANSWER_LIMIT_MS),
		});
		if (!response.ok)
			throw new Error(`${service.name} search answered ${response.status}: ${problemIn(await response.text())}`);
		return (service.hits(await response.json()) ?? []).flatMap(({ title, url, text = "" }) =>
			url ? [{ title: title ?? url, url, snippet: text.replace(/\s+/g, " ").slice(0, LONGEST_SNIPPET) }] : [],
		);
	};
}

export function availableSearchEngines(): SearchEngineId[] {
	return SERVICES.filter((service) => keyValue(service.keyId)).map((service) => service.id);
}

export function webSearch(): WebSearch | null {
	const preferred = readSettings()?.tools?.searchEngine;
	if (preferred) {
		const chosen = SERVICES.find((service) => service.id === preferred);
		const key = chosen ? keyValue(chosen.keyId) : undefined;
		if (chosen && key) return searchWith(chosen, key);
	}
	for (const service of SERVICES) {
		const key = keyValue(service.keyId);
		if (key) return searchWith(service, key);
	}
	return null;
}
