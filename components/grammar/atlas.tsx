"use client";

import { useState } from "react";
import Link from "next/link";
import { TodayLink } from "@/components/today-link";
import { cn } from "@/lib/utils";
import { SidebarToggle } from "@/components/sidebar";
import {
	ATLAS_CASES,
	ATLAS_GENDERS,
	SLOVAK_CASE_REFERENCE,
	pronounReferenceFor,
	slipLine,
	unitInfo,
	type AtlasCell,
	type GrammarLookupItem,
	type PronounReference,
} from "@/src/core";
import { useActiveLanguage } from "@/components/speech";
import { CaseReferenceStrip, GrammarTabs, syncGrammarTabUrl, type GrammarTab } from "@/components/grammar/grammar-tabs";
import { PronounsTab } from "@/components/grammar/pronouns-tab";
import { LookupTab } from "@/components/grammar/lookup-tab";

export type { GrammarTab };

const cellKey = (row: AtlasCell["row"], col: AtlasCell["col"]) => `${row}-${col}`;

export function GrammarAtlas({
	initial,
	initialTab = "cases",
	initialWord,
	initialLookup = [],
	pronouns = pronounReferenceFor("slovak"),
}: {
	initial: AtlasCell[] | null;
	initialTab?: GrammarTab;
	initialWord?: string;
	initialLookup?: GrammarLookupItem[];
	pronouns?: PronounReference | null;
}) {
	const lang = useActiveLanguage();
	const cells = initial ?? [];
	const byKey = new Map(cells.map((cell) => [cellKey(cell.row, cell.col), cell]));
	const first = cells.find((cell) => cell.unit) ?? null;
	const [selected, setSelected] = useState<AtlasCell | null>(first);
	const resolvedInitialTab: GrammarTab = initialTab === "pronouns" && !pronouns ? "cases" : initialTab;
	const [activeTab, setActiveTabState] = useState<GrammarTab>(resolvedInitialTab);
	const selectedUnit = selected?.unit ? unitInfo(selected.unit) : null;
	const caseReference = selected ? SLOVAK_CASE_REFERENCE[selected.row] : null;

	const setActiveTab = (tab: GrammarTab) => {
		setActiveTabState(tab);
		syncGrammarTabUrl(tab);
	};

	return (
		<div className="relative min-h-dvh bg-background">
			<div className="lanna-drag absolute inset-x-0 top-0 h-13" aria-hidden="true" />
			<header className="sticky top-0 z-10 flex items-center gap-2 bg-background px-3 py-2">
				<SidebarToggle />
			</header>
			<main
				className={cn("mx-auto w-full px-5 pb-16", activeTab === "pronouns" ? "max-w-4xl" : "max-w-3xl")}
				data-testid="grammar"
			>
				<TodayLink />
				<h1 className="mt-3 text-[34px] font-semibold leading-[1.15] tracking-[-0.028em] text-foreground">Grammar</h1>
				{!first ? (
					<p className="q-line dim mt-2 max-w-2xl" data-testid="grammar-none">
						The case and gender table is built for Slovak only. For the language you are learning now, each grammar
						lesson in Curriculum carries its rule.
					</p>
				) : (
					<>
						<GrammarTabs activeTab={activeTab} hasPronouns={!!pronouns} onSelect={setActiveTab} />

						{activeTab === "cases" && (
							<>
								<p className="q-line dim mt-5 max-w-2xl">
									Each cell shows how often your first answer was exact, including accents, without help. Point at a
									cell to read its rule, prepositions, and what went wrong, then click it to practice.{" "}
									<span className="font-semibold text-foreground">Not tried</span> means the drill is there and you have
									not done it. A grey cell with a reason in it, like{" "}
									<span className="font-semibold text-foreground">dictionary form</span>, has no drill because the word
									does not change.
								</p>

								<table
									className="mt-7 w-full border-separate border-spacing-1.5 text-center"
									data-testid="grammar-atlas"
								>
									<thead>
										<tr>
											<th scope="col" className="w-28 p-0">
												<span className="sr-only">Case</span>
											</th>
											{ATLAS_GENDERS.map((gender) => (
												<th key={gender.id} scope="col" className="p-1 pb-2 text-xs font-semibold text-ink-2">
													<span className="block capitalize">{gender.english}</span>
													<span className="block font-normal text-ink-3" lang={lang?.code}>
														{gender.slovak}
													</span>
												</th>
											))}
										</tr>
									</thead>
									<tbody>
										{ATLAS_CASES.map((row) => (
											<tr key={row.case}>
												<th scope="row" className="p-1 text-left align-middle">
													<span className="block text-sm font-semibold text-foreground capitalize">{row.english}</span>
													<span className="block text-xs text-ink-3" lang={lang?.code}>
														{row.slovak}
													</span>
												</th>
												{ATLAS_GENDERS.map((gender) => {
													const cell = byKey.get(cellKey(row.case, gender.id))!;
													return (
														<Cell key={gender.id} cell={cell} selected={selected === cell} onSelect={setSelected} />
													);
												})}
											</tr>
										))}
									</tbody>
								</table>

								<div className="q-card mt-6 min-h-24 p-5" data-testid="grammar-rule" aria-live="polite">
									{selected && caseReference ? (
										<>
											<div className="flex flex-wrap items-baseline justify-between gap-2">
												<p className="text-[17px] font-semibold tracking-[-0.015em] text-foreground">
													{selectedUnit ? (
														selectedUnit.title
													) : (
														<>
															<span className="capitalize">{caseReference.english}</span> · {selected.noDrill?.short}
														</>
													)}
												</p>
												<span className="font-prose text-sm text-ink-3" lang={lang?.code ?? "sk"}>
													{caseReference.question}
												</span>
											</div>
											<p className="mt-1.5 text-base text-ink-2">
												{selectedUnit ? selectedUnit.rule : selected.noDrill?.why}
											</p>
											<CaseReferenceStrip reference={caseReference} langCode={lang?.code ?? "sk"} />
											{selectedUnit && <CellRecord cell={selected} />}
										</>
									) : (
										<p className="text-base text-ink-3">Point at a cell to read its rule.</p>
									)}
								</div>
							</>
						)}

						{activeTab === "pronouns" && pronouns && <PronounsTab reference={pronouns} />}
						{activeTab === "lookup" && <LookupTab initialItems={initialLookup} initialWord={initialWord} />}
					</>
				)}
			</main>
		</div>
	);
}

function CellRecord({ cell }: { cell: AtlasCell }) {
	const wrong = slipLine(cell.slips);
	const spoken = slipLine(cell.spoken);
	return (
		<div className="mt-3.5 flex flex-col gap-1 border-t border-border/70 pt-3.5 text-sm text-ink-3">
			{cell.reps > 0 ? (
				<p>
					Exact on the first try · {cell.right} of {cell.reps}
				</p>
			) : (
				!spoken && <p>No first tries here yet.</p>
			)}
			{cell.accents > 0 && <p>Accent-only misses · {cell.accents}</p>}
			{wrong && <p>Wrong on the first try: {wrong}.</p>}
			{spoken && <p>Said wrong in Speak: {spoken}.</p>}
			{cell.unit && (
				<p className="mt-1">
					<Link
						href={`/lesson?unit=${cell.unit}&gender=${cell.col}`}
						className="text-sm font-semibold text-teal-2 underline decoration-teal-line underline-offset-4 hover:text-teal"
					>
						Drill this form ({ATLAS_GENDERS.find((gender) => gender.id === cell.col)?.english ?? cell.col}) →
					</Link>
				</p>
			)}
		</div>
	);
}

function Cell({
	cell,
	selected,
	onSelect,
}: {
	cell: AtlasCell;
	selected: boolean;
	onSelect: (cell: AtlasCell) => void;
}) {
	const base = "flex min-h-14 flex-col items-center justify-center gap-0.5 rounded-lg px-2 py-2 transition-colors";
	if (!cell.unit) {
		const reason = cell.noDrill!;
		return (
			<td className="p-0 align-middle">
				<div
					className={cn(
						base,
						"cursor-default",
						selected ? "shadow-[inset_0_0_0_1.5px_var(--q-line-2)]" : "shadow-[inset_0_0_0_1px_var(--q-line)]",
					)}
					tabIndex={0}
					data-testid={`cell-${cell.row}${cell.col}`}
					onMouseEnter={() => onSelect(cell)}
					onFocus={() => onSelect(cell)}
					onTouchStart={() => onSelect(cell)}
					onClick={() => onSelect(cell)}
				>
					<span className="text-sm text-ink-3">{reason.short}</span>
					{reason.sub && <span className="text-xs text-ink-4">{reason.sub}</span>}
				</div>
			</td>
		);
	}
	const cls = cn(
		base,
		selected ? "bg-teal-wash shadow-[inset_0_0_0_1.5px_var(--q-teal)]" : "bg-card shadow-raise hover:bg-well",
	);
	const inner =
		cell.accuracy === null ? (
			<span className="text-sm text-ink-3">not tried</span>
		) : (
			<span className={cn("text-sm font-bold tabular-nums", cell.accuracy >= 0.8 ? "text-teal-2" : "text-foreground")}>
				{Math.round(cell.accuracy * 100)}%
			</span>
		);
	return (
		<td className="p-0 align-middle">
			<Link
				href={`/lesson?unit=${cell.unit}&gender=${cell.col}`}
				className={cls}
				data-testid={`cell-${cell.row}${cell.col}`}
				onMouseEnter={() => onSelect(cell)}
				onFocus={() => onSelect(cell)}
				onClick={(event) => {
					if (!selected && typeof window !== "undefined" && window.matchMedia("(pointer: coarse)").matches) {
						event.preventDefault();
						onSelect(cell);
						return;
					}
					onSelect(cell);
				}}
				title={cell.reps > 0 ? `${cell.right} of ${cell.reps} exact on the first try` : "No first tries yet"}
			>
				{inner}
				{cell.accuracy === null ? null : (
					<span className="text-xs text-ink-3 tabular-nums">
						{cell.reps} first {cell.reps === 1 ? "try" : "tries"}
					</span>
				)}
			</Link>
		</td>
	);
}
