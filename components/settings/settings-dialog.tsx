"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronLeftIcon, ChevronRightIcon, SearchIcon, XIcon } from "lucide-react";
import { notifySettingsSaved } from "@/components/settings-signal";
import { Button } from "@/components/ui/button";
import { Dialog, DialogOverlay, DialogPortal } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { sharedJson } from "@/lib/shared-fetch";
import { cn } from "@/lib/utils";
import { belongsToLayoutAccent, CURRENT_SETTINGS_VERSION, findItems, type UserSettings } from "@/src/core";
import { SECTION_GROUPS, sectionById, type SectionContext, type SectionId } from "./sections.tsx";

const FIRST_SECTION: SectionId = "learner";

type Loaded = UserSettings | "loading" | "failed";

function useSettings() {
	const [settings, setSettings] = useState<Loaded>("loading");
	const [problem, setProblem] = useState<string | null>(null);

	const load = useCallback(() => {
		setSettings("loading");
		sharedJson<{ settings: UserSettings | null }>("/api/settings")
			.then((body) => setSettings(body.settings ?? { version: CURRENT_SETTINGS_VERSION }))
			.catch(() => setSettings("failed"));
	}, []);
	useEffect(load, [load]);

	const save: SectionContext["save"] = async (name, next) => {
		const response = await fetch(`/api/settings/${name}`, {
			method: "PUT",
			headers: { "content-type": "application/json" },
			body: JSON.stringify(next),
		}).catch(() => null);
		const body = (await response?.json().catch(() => null)) as { settings?: UserSettings; error?: string } | null;
		if (!body?.settings) {
			setProblem(`That setting was not saved. ${body?.error ?? "Check that Lanna is running, then try again."}`);
			return;
		}
		setProblem(null);
		setSettings(body.settings);
		notifySettingsSaved(name);
	};

	return { settings, problem, load, save };
}

function SectionList({
	active,
	onChoose,
	className,
}: {
	active: SectionId;
	onChoose: (id: SectionId) => void;
	className: string;
}) {
	const [query, setQuery] = useState("");
	const searchRef = useRef<HTMLInputElement>(null);
	useEffect(() => {
		if (window.matchMedia("(width >= 48rem)").matches) searchRef.current?.focus();
	}, []);
	const groups = SECTION_GROUPS.map(({ label, sections }) => ({
		label,
		sections: query ? findItems(sections, query, (section) => [section.label, label, section.findBy]) : sections,
	})).filter(({ sections }) => sections.length > 0);

	return (
		<nav
			aria-label="Settings sections"
			data-testid="settings-nav"
			className={cn("flex-col gap-5 overflow-y-auto", className)}
		>
			<div className="relative">
				<SearchIcon
					aria-hidden
					className="pointer-events-none absolute inset-s-3 top-1/2 size-4 -translate-y-1/2 text-ink-3"
				/>
				<Input
					ref={searchRef}
					type="search"
					aria-label="Search settings"
					placeholder="Search"
					value={query}
					data-testid="settings-search"
					className="ps-9 [&::-webkit-search-cancel-button]:appearance-none"
					onChange={(event) => setQuery(event.target.value)}
					onKeyDown={(event) => {
						const best = groups[0]?.sections[0];
						if (event.key === "Enter" && best) onChoose(best.id);
						if (event.key !== "Escape" || !query) return;
						event.stopPropagation();
						setQuery("");
					}}
				/>
			</div>
			{groups.length === 0 && (
				<p className="px-3 text-sm text-pretty text-ink-2" data-testid="settings-search-empty">
					No setting matches “{query}”.
				</p>
			)}
			{groups.map(({ label, sections }) => (
				<div key={label} role="group" aria-label={label} className="flex flex-col gap-0.5">
					<p aria-hidden className="px-3 pb-1 text-xs font-medium text-pretty text-ink-2">
						{label}
					</p>
					{sections.map(({ id, label: name, icon: Icon }) => (
						<button
							key={id}
							type="button"
							aria-current={active === id}
							data-testid={`settings-nav-${id}`}
							onClick={() => onChoose(id)}
							className={cn(
								"flex items-center gap-2.5 rounded-md px-3 py-2 text-start font-ui text-sm text-ink-2 outline-none transition-colors hover:bg-well-2 hover:text-foreground focus-visible:ring-2 focus-visible:ring-teal max-md:min-h-12 max-md:text-base max-md:text-foreground",
								active === id && "md:bg-card md:font-semibold md:text-teal-2 md:shadow-raise",
							)}
						>
							<Icon className={cn("size-4 shrink-0 text-ink-3", active === id && "md:text-teal")} />
							<span className="cap-center flex-1">{name}</span>
							<ChevronRightIcon aria-hidden className="size-4 text-ink-4 md:hidden" />
						</button>
					))}
				</div>
			))}
		</nav>
	);
}

export function SettingsDialog({
	onClose,
	initialSection,
	initialRow,
}: {
	onClose: () => void;
	initialSection: SectionId | null;
	initialRow: string | null;
}) {
	const { settings, problem, load, save } = useSettings();
	const [active, setActive] = useState(initialSection);
	const contentRef = useRef<HTMLDivElement>(null);
	const section = sectionById(active ?? FIRST_SECTION);

	useEffect(() => setActive(initialSection), [initialSection]);
	useEffect(() => {
		contentRef.current?.scrollTo(0, 0);
	}, [active]);
	useEffect(() => {
		const onKeyDown = (event: KeyboardEvent) => {
			if (event.key !== "Escape" || belongsToLayoutAccent(event)) return;
			event.preventDefault();
			event.stopPropagation();
			onClose();
		};
		document.addEventListener("keydown", onKeyDown);
		return () => document.removeEventListener("keydown", onKeyDown);
	}, [onClose]);

	return (
		<Dialog onClose={onClose}>
			<DialogPortal>
				<DialogOverlay data-testid="settings-backdrop" className="max-md:p-0">
					<div
						role="dialog"
						aria-modal="true"
						aria-label="Settings"
						data-testid="settings-dialog"
						className="lanna-dialog-in relative flex h-[680px] max-h-[88dvh] w-full max-w-[960px] overflow-hidden rounded-xl bg-card shadow-raise-hi max-md:h-dvh max-md:max-h-none max-md:rounded-none"
					>
						<SectionList
							active={section.id}
							onChoose={setActive}
							className={cn(
								"w-56 shrink-0 bg-side p-3 max-md:w-full max-md:bg-card max-md:px-4 max-md:pt-16 max-md:pb-6",
								active === null ? "flex" : "flex max-md:hidden",
							)}
						/>
						<div className={cn("flex min-w-0 flex-1 flex-col max-md:pt-14", active === null && "max-md:hidden")}>
							{problem && (
								<p
									role="alert"
									data-testid="settings-error"
									className="mx-8 mt-7 rounded-md bg-miss-soft px-3 py-2 text-sm text-pretty text-miss max-md:mx-4 max-md:mt-2"
								>
									{problem}
								</p>
							)}
							<div ref={contentRef} className="min-h-0 flex-1 overflow-y-auto" data-testid="settings-content">
								{settings === "loading" && (
									<p role="status" className="px-8 py-7 text-sm text-pretty text-ink-2">
										Loading your settings…
									</p>
								)}
								{settings === "failed" && (
									<div className="flex flex-col items-start gap-3 px-8 py-7">
										<p className="text-sm text-pretty text-ink-2">Lanna could not read your settings.</p>
										<Button variant="outline" onClick={load} data-testid="settings-retry">
											Try again
										</Button>
									</div>
								)}
								{typeof settings === "object" &&
									section.render({ settings, save, close: onClose, show: setActive, row: initialRow })}
							</div>
						</div>
						<div className="absolute inset-x-0 top-0 flex h-14 items-center gap-2 px-2 md:hidden">
							{active === null ? (
								<h1 className="flex-1 px-2 font-ui text-xl font-semibold tracking-[-0.02em] text-balance text-foreground">
									Settings
								</h1>
							) : (
								<button
									type="button"
									data-testid="settings-back"
									onClick={() => setActive(null)}
									className="flex h-11 items-center gap-1 rounded-md px-2 font-ui text-base text-ink-2 hover:bg-well"
								>
									<ChevronLeftIcon className="size-5" />
									<span className="cap-center">Settings</span>
								</button>
							)}
						</div>
						<button
							type="button"
							aria-label="Close settings"
							data-testid="settings-close"
							onClick={onClose}
							className="q-hit absolute inset-e-3 top-3 grid size-8 place-items-center rounded-md text-ink-3 outline-none transition-colors hover:bg-well hover:text-foreground focus-visible:ring-2 focus-visible:ring-teal"
						>
							<XIcon className="size-4" />
						</button>
					</div>
				</DialogOverlay>
			</DialogPortal>
		</Dialog>
	);
}
