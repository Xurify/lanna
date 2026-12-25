export type NavId =
	| "today"
	| "ask"
	| "curriculum"
	| "review"
	| "read"
	| "listen"
	| "watch"
	| "speak"
	| "write"
	| "eargym"
	| "fluency"
	| "words"
	| "grammar"
	| "notes"
	| "progress";

interface NavItemDef {
	id: NavId;
	href: string;
	label: string;
	hint: string;
	also?: readonly string[];
	badge?: string;
}

export type NavGroupId = "main" | "practice" | "reference";
export type NavGroupOpenState = Partial<Record<NavGroupId, boolean>>;

export const NAV_GROUPS_COOKIE = "lanna-nav-groups";

interface NavGroupDef {
	id: NavGroupId;
	label: string | null;
	items: readonly NavItemDef[];
}

export const PROGRESS_LINKS = [
	{ href: "/log", label: "Log" },
	{ href: "/milestones", label: "Milestones" },
	{ href: "/mistakes", label: "Mistakes" },
] as const;

export const NAV: readonly NavGroupDef[] = [
	{
		id: "main",
		label: null,
		items: [
			{ id: "today", href: "/", label: "Today", hint: "The plan for today" },
			{
				id: "curriculum",
				href: "/curriculum",
				label: "Path",
				hint: "Your climb, level by level and chapter by chapter",
				also: ["/exam"],
			},
			{
				id: "progress",
				href: "/progress",
				label: "Progress",
				hint: "Skill results, practice history and goals",
				also: PROGRESS_LINKS.map((link) => link.href),
			},
			{
				id: "ask",
				href: "/chat/new",
				label: "Ask",
				hint: "Any question about the language, answered with a drawing",
				also: ["/chat"],
			},
			{ id: "review", href: "/review", label: "Review", hint: "Your word deck" },
		],
	},
	{
		id: "practice",
		label: "Practice",
		items: [
			{ id: "read", href: "/read", label: "Read", hint: "Stories, every word tappable" },
			{ id: "listen", href: "/listen", label: "Listen", hint: "Ten sentences you can follow" },
			{ id: "watch", href: "/watch", label: "Media", hint: "Videos and songs, with the text under them" },
			{ id: "speak", href: "/speak", label: "Speak", hint: "A scene said out loud" },
			{
				id: "write",
				href: "/write",
				label: "Write",
				hint: "Your own text, read quietly, questions instead of corrections",
			},
			{
				id: "eargym",
				href: "/phonology",
				label: "Ear gym",
				hint: "Which of two close words did you hear",
				also: ["/sound"],
			},
			{ id: "fluency", href: "/speed", label: "Speed", hint: "Known sentences, said faster" },
		],
	},
	{
		id: "reference",
		label: "Reference",
		items: [
			{ id: "words", href: "/words", label: "Words", hint: "Everything you have met" },
			{ id: "grammar", href: "/grammar", label: "Grammar", hint: "Cases, genders, and your score on each" },
			{ id: "notes", href: "/notes", label: "Notes", hint: "Write anything down, with links and videos" },
		],
	},
];

const NAV_ITEMS: readonly NavItemDef[] = NAV.flatMap((g) => g.items);
export function navItemFor(pathname: string): NavItemDef | undefined {
	return NAV_ITEMS.find((i) =>
		i.href === "/"
			? pathname === "/"
			: pathname === i.href ||
				pathname.startsWith(`${i.href}/`) ||
				i.also?.some((a) => pathname === a || pathname.startsWith(`${a}/`)),
	);
}

export function rendersAhead(pathname: string): boolean {
	return NAV_ITEMS.some((i) => i.href === pathname) || PROGRESS_LINKS.some((link) => link.href === pathname);
}

const COLLAPSIBLE_GROUPS: ReadonlySet<NavGroupId> = new Set(["practice", "reference"]);

export function parseNavGroups(raw: string | undefined): NavGroupOpenState {
	if (!raw) return {};
	const state: NavGroupOpenState = {};
	for (const part of raw.split(",")) {
		const [id, value] = part.split(":");
		if (!COLLAPSIBLE_GROUPS.has(id as NavGroupId)) continue;
		if (value === "1") state[id as NavGroupId] = true;
		else if (value === "0") state[id as NavGroupId] = false;
	}
	return state;
}

export function serializeNavGroups(state: NavGroupOpenState): string {
	return (Object.entries(state) as [NavGroupId, boolean | undefined][])
		.filter(([id, open]) => COLLAPSIBLE_GROUPS.has(id) && typeof open === "boolean")
		.map(([id, open]) => `${id}:${open ? "1" : "0"}`)
		.join(",");
}

export function isNavGroupOpen(
	group: Pick<NavGroupDef, "id" | "items">,
	current: NavId | undefined,
	saved: NavGroupOpenState,
): boolean {
	return saved[group.id] ?? group.items.some((item) => item.id === current);
}

export function saveNavGroups(state: NavGroupOpenState): void {
	try {
		const value = serializeNavGroups(state);
		document.cookie = `${NAV_GROUPS_COOKIE}=${value}; path=/; max-age=31536000; samesite=lax`;
	} catch {}
}
