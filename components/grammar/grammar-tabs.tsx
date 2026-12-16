"use client";

import { BookOpenTextIcon, SearchIcon, TableIcon, UsersIcon, Volume2Icon } from "lucide-react";
import { speak } from "@/components/speech";
import { cn } from "@/lib/utils";
import type { CaseReferenceInfo } from "@/src/core";

export type GrammarTab = "cases" | "pronouns" | "lookup";

export function GrammarTabs({
	activeTab,
	hasPronouns,
	onSelect,
}: {
	activeTab: GrammarTab;
	hasPronouns: boolean;
	onSelect: (tab: GrammarTab) => void;
}) {
	const tabs: readonly GrammarTab[] = hasPronouns ? ["cases", "pronouns", "lookup"] : ["cases", "lookup"];

	return (
		<div
			role="tablist"
			aria-label="Grammar sections"
			onKeyDown={(event) => {
				const index = tabs.indexOf(activeTab);
				const nextIndex =
					event.key === "ArrowRight"
						? index + 1
						: event.key === "ArrowLeft"
							? index - 1
							: event.key === "Home"
								? 0
								: event.key === "End"
									? tabs.length - 1
									: null;
				if (nextIndex === null) return;
				event.preventDefault();
				const nextTab = tabs[(nextIndex + tabs.length) % tabs.length]!;
				onSelect(nextTab);
				event.currentTarget.querySelector<HTMLElement>(`[data-tab="${nextTab}"]`)?.focus();
			}}
			className="mt-4 flex overflow-x-auto border-b border-border/80"
		>
			<GrammarTabButton
				tab="cases"
				active={activeTab === "cases"}
				onSelect={() => onSelect("cases")}
				icon={<TableIcon aria-hidden className="size-4 shrink-0" />}
				label="Cases"
			/>
			{hasPronouns && (
				<GrammarTabButton
					tab="pronouns"
					active={activeTab === "pronouns"}
					onSelect={() => onSelect("pronouns")}
					icon={<UsersIcon aria-hidden className="size-4 shrink-0" />}
					label="Pronouns"
				/>
			)}
			<GrammarTabButton
				tab="lookup"
				active={activeTab === "lookup"}
				onSelect={() => onSelect("lookup")}
				icon={<SearchIcon aria-hidden className="size-4 shrink-0" />}
				label="Lookup"
			/>
		</div>
	);
}

function GrammarTabButton({
	tab,
	active,
	onSelect,
	icon,
	label,
}: {
	tab: GrammarTab;
	active: boolean;
	onSelect: () => void;
	icon: React.ReactNode;
	label: string;
}) {
	return (
		<button
			type="button"
			role="tab"
			aria-selected={active}
			tabIndex={active ? 0 : -1}
			data-tab={tab}
			data-testid={`grammar-tab-${tab}`}
			onClick={onSelect}
			className={cn(
				"flex min-h-11 shrink-0 items-center gap-2 whitespace-nowrap px-3 py-3 font-ui text-sm font-semibold transition-colors sm:px-5",
				active
					? "text-foreground shadow-[inset_0_-2px_0_var(--q-teal)]"
					: "text-muted-foreground hover:text-foreground",
			)}
		>
			{icon}
			<span className="cap-center">{label}</span>
		</button>
	);
}

export function CaseReferenceStrip({
	reference,
	langCode,
	showRole = true,
}: {
	reference: CaseReferenceInfo;
	langCode?: string;
	showRole?: boolean;
}) {
	return (
		<div className="mt-4 space-y-2 border-t border-border/70 pt-3.5 text-sm">
			{showRole && (
				<p className="text-ink-2">
					<span className="font-semibold text-foreground capitalize">{reference.english}:</span> {reference.role}
				</p>
			)}
			{reference.markers.length > 0 ? (
				<div className="flex flex-wrap items-center gap-1.5">
					<span className="inline-flex items-center gap-1 text-xs font-semibold text-ink-3">
						<BookOpenTextIcon aria-hidden className="size-3.5 shrink-0" />
						<span className="cap-center">{reference.markersLabel}</span>
					</span>
					{reference.markers.map((marker) => (
						<span
							key={marker}
							lang={langCode}
							className="rounded-md bg-accent/60 px-2 py-0.5 font-prose text-xs text-foreground"
						>
							{marker}
						</span>
					))}
				</div>
			) : reference.markerNote ? (
				<p className="text-xs text-ink-3">{reference.markerNote}</p>
			) : null}
			{reference.examples.length > 0 && (
				<div className="flex flex-wrap gap-x-4 gap-y-1.5 pt-0.5 text-xs text-ink-3">
					{reference.examples.map((example) => (
						<button
							key={example.text}
							type="button"
							onClick={() => void speak(example.text).catch(() => {})}
							title={`Listen to ${example.text}`}
							className="inline-flex items-center gap-1.5 rounded-md py-0.5 text-left transition-colors hover:text-foreground"
						>
							<Volume2Icon aria-hidden className="size-3 shrink-0 text-ink-3" />
							<span>
								<span className="font-prose font-medium text-foreground" lang={langCode}>
									{example.text}
								</span>{" "}
								<span>— {example.en}</span>
							</span>
						</button>
					))}
				</div>
			)}
		</div>
	);
}

export function syncGrammarTabUrl(tab: GrammarTab) {
	if (typeof window === "undefined") return;
	const url = new URL(window.location.href);
	if (tab === "cases") {
		url.searchParams.delete("tab");
		url.searchParams.delete("word");
	} else {
		url.searchParams.set("tab", tab);
		if (tab !== "lookup") url.searchParams.delete("word");
	}
	window.history.replaceState(null, "", url);
}
