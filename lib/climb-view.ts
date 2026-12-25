import { rememberInCookie } from "./remember";

export const CLIMB_VIEW_COOKIE = "lanna-climb-view";
export type ClimbView = "chapters" | "mountain";

export const CLIMB_VIEWS: readonly { id: ClimbView; label: string }[] = [
	{ id: "chapters", label: "Chapters" },
	{ id: "mountain", label: "Mountain" },
];

const LEGACY: Record<string, ClimbView> = { path: "chapters" };

const toView = (v: unknown): ClimbView | undefined =>
	v === "chapters" || v === "mountain" ? v : typeof v === "string" ? LEGACY[v] : undefined;

export function resolveClimbView(param: string | string[] | null | undefined, cookie: string | undefined): ClimbView {
	return toView(Array.isArray(param) ? param[0] : param) ?? toView(cookie) ?? "chapters";
}

export function saveClimbView(view: ClimbView): void {
	try {
		rememberInCookie(CLIMB_VIEW_COOKIE, view);
	} catch {}
}
