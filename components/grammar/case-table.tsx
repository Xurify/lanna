"use client";

import { useState } from "react";
import Link from "next/link";
import { TodayLink } from "@/components/today-link";
import { cn } from "@/lib/utils";
import { SidebarToggle } from "@/components/sidebar";
import {
	caseReferenceFor,
	slipLine,
	unitInfo,
	type CaseTableCell,
	type CaseTableRow,
	type GrammarLookupItem,
	type PronounReference,
	type UnitId,
} from "@/src/core";
import { useActiveLanguage } from "@/components/speech";
import { CaseReferenceStrip, GrammarTabs, syncGrammarTabUrl, type GrammarTab } from "@/components/grammar/grammar-tabs";
import { PronounsTab } from "@/components/grammar/pronouns-tab";
import { LookupTab } from "@/components/grammar/lookup-tab";

const NUMBER_LABEL = { singular: "Singular", plural: "Plural" } as const;

export function CaseTable({
	rows,
	languageId,
	initialTab = "cases",
	initialWord,
	initialLookup = [],
	pronouns = null,
}: {
	rows: CaseTableRow[];
	languageId?: string;
	initialTab?: GrammarTab;
	initialWord?: string;
	initialLookup?: GrammarLookupItem[];
	pronouns?: PronounReference | null;
}) {
	const lang = useActiveLanguage();
	const activeLanguageId = languageId ?? lang?.id ?? "";
	const first = rows.flatMap((row) => row.cells).find((cell) => cell.unit) ?? rows[0]?.cells[0] ?? null;
	const [selected, setSelected] = useState<CaseTableCell | null>(first);
	const resolvedInitialTab: GrammarTab = initialTab === "pronouns" && !pronouns ? "cases" : initialTab;
	const [activeTab, setActiveTabState] = useState<GrammarTab>(resolvedInitialTab);
	const selectedRow = selected ? rows.find((row) => row.tag === selected.case) : undefined;
	const lesson = selected?.unit ? unitInfo(selected.unit as UnitId) : null;
	const caseReference = selectedRow ? caseReferenceFor(activeLanguageId, selectedRow.tag) : null;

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
				className={cn("mx-auto w-full px-4 pb-16 sm:px-5", activeTab === "pronouns" ? "max-w-4xl" : "max-w-3xl")}
				data-testid="grammar"
			>
				<TodayLink />
				<h1 className="mt-2 text-[28px] font-semibold leading-[1.15] tracking-[-0.028em] text-foreground sm:mt-3 sm:text-[34px]">
					Grammar
				</h1>

				<GrammarTabs activeTab={activeTab} hasPronouns={!!pronouns} onSelect={setActiveTab} />

				{activeTab === "cases" && (
					<>
						<p className="q-line dim mt-4 max-w-2xl text-sm sm:mt-5 sm:text-base">
							Every case of {lang?.english ?? "the language"}, singular and plural. Select a cell for its rule, or open
							its drill.
						</p>

						{rows.length === 0 ? (
							<p className="q-line dim mt-6 max-w-2xl" data-testid="grammar-none">
								This course has no case lessons yet. Each grammar lesson in Curriculum carries its rule.
							</p>
						) : (
							<>
								<table
									className="mt-5 w-full table-fixed border-separate border-spacing-1 text-center sm:mt-7 sm:border-spacing-1.5"
									data-testid="grammar-cases"
								>
									<thead>
										<tr>
											<th scope="col" className="p-0 text-left">
												<span className="sr-only">Case</span>
											</th>
											{(["singular", "plural"] as const).map((number) => (
												<th
													key={number}
													scope="col"
													className="w-[33%] p-0.5 pb-1.5 text-xs font-semibold text-ink-2 sm:w-[34%] sm:p-1 sm:pb-2"
												>
													{NUMBER_LABEL[number]}
												</th>
											))}
										</tr>
									</thead>
									<tbody>
										{rows.map((row) => (
											<tr key={row.tag}>
												<th scope="row" className="p-0.5 pr-1 text-left align-middle sm:p-1">
													<span className="block text-[13px] font-semibold text-foreground capitalize sm:text-sm">
														{row.tag}
													</span>
													{row.native && (
														<span className="block text-[11px] text-ink-3 sm:text-xs" lang={lang?.code}>
															{row.native}
														</span>
													)}
												</th>
												{row.cells.map((cell) => (
													<Cell key={cell.number} cell={cell} selected={selected === cell} onSelect={setSelected} />
												))}
											</tr>
										))}
									</tbody>
								</table>

								<div className="q-card mt-6 min-h-24 p-5" data-testid="grammar-rule" aria-live="polite">
									{selected && selectedRow ? (
										<>
											<div className="flex flex-wrap items-baseline justify-between gap-2">
												<p className="text-[17px] font-semibold tracking-[-0.015em] text-foreground">
													<span className="capitalize">{selectedRow.tag}</span> {selected.number}
													{selectedRow.native && (
														<span className="font-normal text-ink-3" lang={lang?.code}>
															{" "}
															· {selectedRow.native}
														</span>
													)}
												</p>
												{caseReference?.question && (
													<span className="font-prose text-sm text-ink-3" lang={lang?.code}>
														{caseReference.question}
													</span>
												)}
											</div>
											{selectedRow.means && <p className="mt-1 text-sm text-ink-3">{selectedRow.means}</p>}
											{lesson ? (
												<>
													<p className="mt-3 text-base font-semibold text-foreground">{lesson.title}</p>
													<p className="mt-1 text-base text-ink-2">{lesson.rule}</p>
													{caseReference && (
														<CaseReferenceStrip reference={caseReference} langCode={lang?.code} showRole={false} />
													)}
													<CellRecord cell={selected} />
												</>
											) : (
												<>
													<p className="mt-3 text-base text-ink-2">{selected.noDrill?.why}</p>
													{caseReference && (
														<CaseReferenceStrip reference={caseReference} langCode={lang?.code} showRole={false} />
													)}
													{selected.tutor && (
														<p className="mt-3 border-t border-border/70 pt-3 text-sm text-ink-3">
															Practiced with the tutor in{" "}
															<Link
																href="/curriculum"
																className="font-semibold text-teal-2 underline decoration-teal-line underline-offset-4 hover:text-teal"
															>
																Curriculum
															</Link>
															: {selected.tutor.title}.
														</p>
													)}
												</>
											)}
										</>
									) : (
										<p className="text-base text-ink-3">Select a cell to read its rule.</p>
									)}
								</div>
							</>
						)}
					</>
				)}

				{activeTab === "pronouns" && pronouns && <PronounsTab reference={pronouns} />}
				{activeTab === "lookup" && <LookupTab initialItems={initialLookup} initialWord={initialWord} />}
			</main>
		</div>
	);
}

function CellRecord({ cell }: { cell: CaseTableCell }) {
	const wrong = slipLine(cell.slips);
	return (
		<div className="mt-3.5 flex flex-col gap-1 border-t border-border/70 pt-3.5 text-sm text-ink-3">
			{cell.reps > 0 ? (
				<p>
					Exact on the first try · {cell.right} of {cell.reps}
				</p>
			) : (
				<p>No first tries here yet.</p>
			)}
			{cell.accents > 0 && <p>Accent-only misses · {cell.accents}</p>}
			{wrong && <p>Wrong on the first try: {wrong}.</p>}
			{cell.unit && (
				<p className="mt-1">
					<Link
						href={`/lesson?unit=${cell.unit}`}
						className="text-sm font-semibold text-teal-2 underline decoration-teal-line underline-offset-4 hover:text-teal"
					>
						Practice this lesson →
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
	cell: CaseTableCell;
	selected: boolean;
	onSelect: (cell: CaseTableCell) => void;
}) {
	const base =
		"flex min-h-12 flex-col items-center justify-center gap-0.5 rounded-lg px-1.5 py-1.5 transition-colors sm:min-h-14 sm:px-2 sm:py-2";
	const testId = `cell-${cell.case}-${cell.number}`;
	if (!cell.unit) {
		return (
			<td className="p-0 align-middle">
				<div
					className={cn(
						base,
						"cursor-default",
						selected ? "shadow-[inset_0_0_0_1.5px_var(--q-line-2)]" : "shadow-[inset_0_0_0_1px_var(--q-line)]",
					)}
					tabIndex={0}
					data-testid={testId}
					onMouseEnter={() => onSelect(cell)}
					onFocus={() => onSelect(cell)}
					onTouchStart={() => onSelect(cell)}
					onClick={() => onSelect(cell)}
				>
					<span className="text-xs leading-tight text-ink-3 sm:text-sm">{cell.noDrill?.short}</span>
				</div>
			</td>
		);
	}
	return (
		<td className="p-0 align-middle">
			<Link
				href={`/lesson?unit=${cell.unit}`}
				className={cn(
					base,
					selected ? "bg-teal-wash shadow-[inset_0_0_0_1.5px_var(--q-teal)]" : "bg-card shadow-raise hover:bg-well",
				)}
				data-testid={testId}
				title={cell.reps > 0 ? `${cell.right} of ${cell.reps} exact on the first try` : "No first tries yet"}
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
			>
				{cell.accuracy === null ? (
					<span className="text-xs text-ink-3 sm:text-sm">not tried</span>
				) : (
					<>
						<span
							className={cn("text-sm font-bold tabular-nums", cell.accuracy >= 0.8 ? "text-teal-2" : "text-foreground")}
						>
							{Math.round(cell.accuracy * 100)}%
						</span>
						<span className="text-[11px] text-ink-3 tabular-nums sm:text-xs">
							{cell.reps} first {cell.reps === 1 ? "try" : "tries"}
						</span>
					</>
				)}
			</Link>
		</td>
	);
}
