export type NavId =
	| "today"
	| "ask"
	| "curriculum"
	| "review"
	| "read"
	| "listen"
	| "watch"
	| "speak"
	| "eargym"
	| "fluency"
	| "words"
	| "grammar"
	| "notes"
	| "progress"
	| "milestones"
	| "mistakes"
	| "log";

interface NavItemDef {
	id: NavId;
	href: string;
	label: string;
	hint: string;
	also?: readonly string[];
	badge?: string;
}

interface NavGroupDef {
	id: "main" | "practice" | "understand" | "track" | "trial";
	label: string | null;
	items: readonly NavItemDef[];
}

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
			{ id: "progress", href: "/progress", label: "Progress", hint: "Skill results, practice history and goals" },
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
		id: "understand",
		label: "Understand",
		items: [
			{ id: "words", href: "/words", label: "Words", hint: "Everything you have met" },
			{ id: "grammar", href: "/grammar", label: "Grammar", hint: "Cases, genders, and your score on each" },
			{ id: "notes", href: "/notes", label: "Notes", hint: "Write anything down, with links and videos" },
		],
	},
	{
		id: "track",
		label: "Track",
		items: [
			{ id: "milestones", href: "/milestones", label: "Milestones", hint: "When you can handle real situations" },
			{
				id: "mistakes",
				href: "/mistakes",
				label: "Mistakes",
				hint: "What goes wrong and whether it is getting better",
			},
			{ id: "log", href: "/log", label: "Log", hint: "What you did, day by day" },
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
	return NAV_ITEMS.some((i) => i.href === pathname);
}
