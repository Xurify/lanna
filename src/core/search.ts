// Google's Custom Search engine was closed to new customers and retires in January 2027.

export interface SearchHit {
	title: string;
	url: string;
	snippet: string;
}

export type SearchEngineId = "context" | "tavily" | "brave";

export interface SearchProvider {
	id: SearchEngineId;
	search(query: string, count: number): Promise<SearchHit[]>;
}

export interface SearchStatus {
	available: boolean;
	engine: SearchEngineId | null;
	reason: string;
}
