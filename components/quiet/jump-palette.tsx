"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { QIcon } from "@/components/quiet/icon";
import { renderAhead } from "@/components/instant-navigation";
import { insertAtCaret } from "@/components/diacritic-bar";
import { useSidebar } from "@/components/sidebar";
import { useSettingsDialog } from "@/components/settings/settings-context";
import { belongsToLayoutAccent, fuzzyScore } from "@/src/core";
import { cn } from "@/lib/utils";

interface Place {
	id: string;
	title: string;
	hint: string;
	icon: React.ReactNode;
	run: (go: (href: string) => void) => void;
	words?: string;
}

const SLOVAK_LETTERS = ["á", "ä", "č", "ď", "é", "í", "ĺ", "ľ", "ň", "ó", "ô", "ŕ", "š", "ť", "ú", "ý", "ž"];

const ROUTES: Array<{
	title: string;
	hint: string;
	href: string;
	icon: React.ComponentProps<typeof QIcon>["name"];
	words?: string;
}> = [
	{ title: "Today", hint: "The plan for today", href: "/", icon: "flag" },
	{ title: "Review", hint: "Your word deck", href: "/review", icon: "review", words: "cards deck spaced" },
	{ title: "Listen", hint: "Ten sentences you can follow", href: "/listen", icon: "listen", words: "hear audio" },
	{
		title: "Read",
		hint: "Stories and your own texts, every word tappable",
		href: "/read",
		icon: "read",
		words: "stories episode library import paste article url link",
	},
	{
		title: "Media",
		hint: "Videos and songs, with the text under them",
		href: "/watch",
		icon: "play",
		words: "youtube video spotify song track watch",
	},
	{
		title: "Notes",
		hint: "Write anything down, with links and videos",
		href: "/notes",
		icon: "read",
		words: "notes notebook phrases write link links bookmark youtube video timestamps",
	},
	{ title: "Speak", hint: "A scene said out loud", href: "/speak", icon: "speak", words: "scene talk voice" },
	{
		title: "Ear gym",
		hint: "Which of two close words did you hear",
		href: "/phonology",
		icon: "listen",
		words: "phonology minimal pairs sound contrast ear hvpt sounds sound guide rhythm mouth articulation",
	},
	{
		title: "Talk in writing",
		hint: "A role-play in writing",
		href: "/speak/tutor?mode=typed",
		icon: "tutor",
		words: "chat typed",
	},
	{
		title: "Speed",
		hint: "Known sentences, said faster",
		href: "/speed?mode=fast",
		icon: "fast",
		words: "say it faster speed",
	},
	{
		title: "Blitz",
		hint: "60 seconds: answer as many as you can",
		href: "/lesson?mode=blitz",
		icon: "fast",
		words: "speed",
	},
	{ title: "Words", hint: "Everything you have met", href: "/words", icon: "words", words: "vocabulary lexicon" },
	{
		title: "Grammar",
		hint: "Cases, genders, and your score on each",
		href: "/grammar",
		icon: "grammar",
		words: "atlas cases prepositions",
	},
	{
		title: "Pronouns",
		hint: "Personal and reflexive pronoun forms across all six cases",
		href: "/grammar?tab=pronouns",
		icon: "grammar",
		words: "ja ty on ona oni neho nemu nim pronouns",
	},
	{
		title: "Word forms lookup",
		hint: "Look up any word's case forms from the dictionary",
		href: "/grammar?tab=lookup",
		icon: "words",
		words: "declension forms table lookup sklonuj",
	},
	{
		title: "Mistakes",
		hint: "What goes wrong and whether it is getting better",
		href: "/mistakes",
		icon: "chart",
		words: "errors weak",
	},
	{
		title: "Mix-ups lesson",
		hint: "Words you give one for the other",
		href: "/lesson?mode=mixups",
		icon: "mix",
		words: "confused",
	},
	{
		title: "Curriculum",
		hint: "Your climb, level by level and chapter by chapter",
		href: "/curriculum",
		icon: "arrow",
		words: "climb path levels chapters",
	},
	{
		title: "Progress",
		hint: "Hours, stamps, the plan's pace",
		href: "/progress",
		icon: "chart",
		words: "plan stamps hours",
	},
	{
		title: "Milestones",
		hint: "When you can handle real situations",
		href: "/milestones",
		icon: "flag",
		words: "level exam",
	},
	{
		title: "Log",
		hint: "What you did, day by day",
		href: "/log",
		icon: "review",
		words: "history sessions journal activity",
	},
	{
		title: "Sources",
		hint: "The research behind each task",
		href: "/sources",
		icon: "read",
		words: "research studies evidence papers references",
	},
	{ title: "Ask the tutor", hint: "Any question about the language", href: "/chat/new", icon: "tutor", words: "chat" },
];

function useUnits(active: boolean) {
	const [units, setUnits] = useState<Array<{ id: string; title: string }>>([]);
	const loaded = useRef(false);
	useEffect(() => {
		if (!active || loaded.current) return;
		loaded.current = true;
		void fetch(`/api/progress?tz=${new Date().getTimezoneOffset()}`)
			.then((response) =>
				response.ok ? (response.json() as Promise<{ units?: Array<{ id: string; title: string }> }>) : null,
			)
			.then((summary) => setUnits((summary?.units ?? []).map((unit) => ({ id: unit.id, title: unit.title }))))
			.catch(() => {
				loaded.current = false;
			});
	}, [active]);
	return units;
}

export function JumpPalette({ letters: lettersOpen, onClose }: { letters: boolean; onClose: () => void }) {
	const router = useRouter();
	const { toggle, open: sidebarOpen } = useSidebar();
	const settings = useSettingsDialog();
	const [queryText, setQueryText] = useState("");
	const [selectedIndex, setSelectedIndex] = useState(0);
	const [letters, setLetters] = useState(lettersOpen);
	const input = useRef<HTMLInputElement>(null);
	const units = useUnits(true);

	useEffect(() => {
		input.current?.focus();
	}, []);

	const places = useMemo<Place[]>(() => {
		const out: Place[] = ROUTES.map((route) => ({
			id: route.href,
			title: route.title,
			hint: route.hint,
			icon: <QIcon name={route.icon} />,
			words: route.words,
			run: (go) => go(route.href),
		}));
		for (const unit of units)
			out.push({
				id: `unit-${unit.id}`,
				title: unit.title,
				hint: "Lesson",
				icon: <QIcon name="grammar" />,
				run: (go) => go(`/lesson?unit=${unit.id}`),
			});
		out.push({
			id: "settings",
			title: "Settings",
			hint: "AI keys, learning, sound, appearance",
			icon: <QIcon name="gear" />,
			words: "keys api options theme day night",
			run: () => settings.open(),
		});
		out.push({
			id: "sidebar",
			title: sidebarOpen ? "Hide the sidebar" : "Show the sidebar",
			hint: "Your tutor chats",
			icon: <QIcon name="tutor" />,
			words: "chats sessions",
			run: () => toggle(),
		});
		return out;
	}, [units, settings, sidebarOpen, toggle]);

	const shown = useMemo(() => {
		const query = queryText.trim();
		if (!query) return places.slice(0, 12);
		return places
			.map((place) => ({ place, score: fuzzyScore(query, place.title, place.hint, place.words ?? "") }))
			.filter((entry): entry is { place: Place; score: number } => entry.score !== null)
			.sort((left, right) => right.score - left.score)
			.slice(0, 12)
			.map((entry) => entry.place);
	}, [places, queryText]);

	const aimedAt = shown[selectedIndex]?.id;
	useEffect(() => {
		if (aimedAt?.startsWith("/")) renderAhead(aimedAt);
	}, [aimedAt]);

	const run = (place: Place | undefined) => {
		if (!place) return;
		onClose();
		place.run((href) => router.push(href));
	};

	return (
		<div
			className="fixed inset-0 z-50 flex items-start justify-center px-4 pt-[14vh]"
			data-testid="jump-palette"
			role="dialog"
			aria-modal="true"
			aria-label="Find a word, a unit, or a task"
		>
			<div className="absolute inset-0 bg-foreground/25" onClick={onClose} aria-hidden="true" />
			<div className="q-card relative w-full max-w-[640px] overflow-hidden" style={{ boxShadow: "var(--q-raise-hi)" }}>
				<div className="flex items-center gap-2.5 border-b border-border px-3.5" style={{ height: 52 }}>
					<QIcon name="search" className="size-[17px] text-ink-3" />
					<input
						ref={input}
						value={queryText}
						onChange={(event) => {
							setQueryText(event.target.value);
							setSelectedIndex(0);
						}}
						onKeyDown={(event) => {
							if (belongsToLayoutAccent(event.nativeEvent)) return;
							if (event.key === "Escape") onClose();
							else if (event.key === "ArrowDown") {
								event.preventDefault();
								setSelectedIndex((index) => Math.min(shown.length - 1, index + 1));
							} else if (event.key === "ArrowUp") {
								event.preventDefault();
								setSelectedIndex((index) => Math.max(0, index - 1));
							} else if (event.key === "Enter") {
								event.preventDefault();
								run(shown[selectedIndex]);
							}
						}}
						placeholder="Find a word, a unit, or a task…"
						aria-label="Find a word, a unit, or a task"
						className="min-w-0 flex-1 bg-transparent text-[15px] text-foreground outline-none placeholder:text-ink-3"
						autoComplete="off"
						spellCheck={false}
					/>
					<button
						type="button"
						className="q-letter"
						aria-label="Special letters"
						aria-pressed={letters}
						onClick={() => setLetters((open) => !open)}
					>
						ä
					</button>
					<kbd className="q-kbd">Esc</kbd>
				</div>
				{letters && (
					<div className="flex flex-wrap gap-1 border-b border-border bg-well px-3 py-2" data-testid="jump-letters">
						{SLOVAK_LETTERS.map((letter) => (
							<button
								key={letter}
								type="button"
								className="q-letter bg-background shadow-[0_0_0_1px_var(--q-line-2)]"
								onMouseDown={(event) => event.preventDefault()}
								onClick={() => input.current && insertAtCaret(input.current, letter)}
							>
								{letter}
							</button>
						))}
					</div>
				)}
				<ul className="max-h-[52vh] overflow-y-auto p-1.5" role="listbox">
					{shown.length === 0 && (
						<li className="px-3 py-6 text-center text-[13px] text-ink-3">Nothing here matches.</li>
					)}
					{shown.map((place, index) => (
						<li key={place.id} role="option" aria-selected={index === selectedIndex}>
							<button
								type="button"
								onMouseMove={() => setSelectedIndex(index)}
								onClick={() => run(place)}
								className={cn(
									"flex w-full items-center gap-3 rounded-sm px-3 py-2 text-left",
									index === selectedIndex && "bg-well",
								)}
							>
								<span className="text-ink-3">{place.icon}</span>
								<span className="min-w-0 flex-1">
									<span className="block truncate text-[14px] text-foreground">{place.title}</span>
									<span className="block truncate text-[12px] text-ink-3">{place.hint}</span>
								</span>
								{index === selectedIndex && (
									<kbd className="q-kbd">
										<QIcon name="enter" />
									</kbd>
								)}
							</button>
						</li>
					))}
				</ul>
			</div>
		</div>
	);
}
