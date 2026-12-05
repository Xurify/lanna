export const SHELF_TABS = ["picks", "videos", "creators", "youtube", "notes"] as const;

export type ShelfTab = (typeof SHELF_TABS)[number];

export function isShelfTab(value: unknown): value is ShelfTab {
	return SHELF_TABS.includes(value as ShelfTab);
}
