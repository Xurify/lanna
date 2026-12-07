export const SHELF_TABS = ["picks", "videos", "creators", "youtube", "notes"] as const;

export type ShelfTab = (typeof SHELF_TABS)[number];

export function isShelfTab(value: unknown): value is ShelfTab {
	return SHELF_TABS.includes(value as ShelfTab);
}

export function tabFromSearch(search: string): ShelfTab | null {
	const tab = new URLSearchParams(search).get("tab");
	return isShelfTab(tab) ? tab : null;
}

export function resolveShelfTab(options: {
	addressSearch?: string;
	initialTab?: ShelfTab;
	lastTab?: ShelfTab | null;
	shownPicks: number;
	libraryCount: number;
	creatorCount: number;
}): ShelfTab {
	const fromAddress = options.addressSearch ? tabFromSearch(options.addressSearch) : null;
	if (fromAddress) return fromAddress;
	if (options.initialTab) return options.initialTab;
	if (options.lastTab) return options.lastTab;
	if (options.shownPicks > 0) return "picks";
	if (options.libraryCount > 0) return "videos";
	if (options.creatorCount > 0) return "creators";
	return "picks";
}
