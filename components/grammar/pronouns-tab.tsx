"use client";

import { useState } from "react";
import { Volume2Icon } from "lucide-react";
import { speak } from "@/components/speech";
import { cn } from "@/lib/utils";
import type { PronounCell, PronounReference } from "@/src/core";

type PronounView = "all" | "after-prep";

function spokenText(cell: PronounCell, view: PronounView): string | null {
	if (view === "after-prep") {
		if (!cell.afterPrep) return null;
		return cell.prepExample ?? cell.afterPrep.split(/[,/]/)[0]?.trim() ?? null;
	}
	if (cell.all === "—") return null;
	return cell.all.split(/[,/]/)[0]?.trim() ?? null;
}

export function PronounsTab({ reference }: { reference: PronounReference }) {
	const [view, setView] = useState<PronounView>("all");
	const [selectedColumnId, setSelectedColumnId] = useState<string>(reference.columns[0]?.id ?? "");
	const effectiveView: PronounView = reference.hasAfterPrepToggle ? view : "all";
	const activeColumn =
		reference.columns.find((column) => column.id === selectedColumnId) ?? reference.columns[0] ?? null;

	return (
		<div className="mt-5 space-y-5 sm:mt-6 sm:space-y-6" data-testid="grammar-pronouns">
			<div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
				<p className="q-line dim max-w-xl text-sm sm:text-base">{reference.intro}</p>
				{reference.hasAfterPrepToggle && (
					<div
						role="group"
						aria-label="Pronoun forms"
						className="flex shrink-0 items-center gap-1.5 font-ui text-xs font-semibold"
					>
						{(
							[
								{ id: "all", label: "All forms" },
								{ id: "after-prep", label: "After preposition" },
							] as const
						).map((option) => (
							<button
								key={option.id}
								type="button"
								aria-pressed={effectiveView === option.id}
								data-testid={`pronouns-mode-${option.id}`}
								onClick={() => setView(option.id)}
								className={cn(
									"rounded-xl px-3 py-1.5 whitespace-nowrap transition-colors q-hit",
									effectiveView === option.id
										? "bg-primary text-primary-foreground"
										: "bg-accent/50 text-muted-foreground hover:bg-accent hover:text-foreground",
								)}
							>
								{option.label}
							</button>
						))}
					</div>
				)}
			</div>

			{activeColumn && (
				<div className="space-y-3 sm:hidden" data-testid="pronouns-mobile">
					<div className="flex flex-wrap gap-1.5" role="listbox" aria-label="Choose a pronoun">
						{reference.columns.map((column) => {
							const active = column.id === activeColumn.id;
							return (
								<button
									key={column.id}
									type="button"
									role="option"
									aria-selected={active}
									onClick={() => setSelectedColumnId(column.id)}
									className={cn(
										"rounded-xl px-2.5 py-1.5 text-left text-xs transition-colors q-hit",
										active
											? "bg-teal-wash font-semibold text-foreground shadow-[inset_0_0_0_1.5px_var(--q-teal)]"
											: "bg-card text-foreground shadow-[inset_0_0_0_1px_var(--q-line)] hover:bg-well",
									)}
								>
									<span className="font-prose text-sm" lang={reference.languageCode}>
										{column.label}
									</span>
									{column.english && <span className="ml-1 text-[11px] text-ink-3">{column.english}</span>}
								</button>
							);
						})}
					</div>

					<div className="overflow-hidden rounded-2xl border border-border bg-card">
						<table className="w-full border-collapse text-left text-sm">
							<thead>
								<tr className="border-b border-border bg-well text-xs font-semibold text-ink-2">
									<th scope="col" className="px-3 py-2">
										Case
									</th>
									<th scope="col" className="px-3 py-2">
										<span className="font-prose text-foreground" lang={reference.languageCode}>
											{activeColumn.label}
										</span>
										{activeColumn.english && (
											<span className="ml-1.5 font-normal text-ink-3">{activeColumn.english}</span>
										)}
									</th>
								</tr>
							</thead>
							<tbody className="divide-y divide-border/70">
								{reference.rows.map((row) => {
									const cell = row.cells[activeColumn.id] ?? { all: "—", afterPrep: null };
									const label = effectiveView === "after-prep" ? (cell.afterPrep ?? "—") : cell.all;
									const phrase = spokenText(cell, effectiveView);
									const highlight = effectiveView === "after-prep" && cell.highlightAfterPrep;
									return (
										<tr key={row.caseTag}>
											<th scope="row" className="w-[44%] px-3 py-2 align-top font-normal">
												<span className="block text-[13px] font-semibold text-foreground capitalize">
													{row.english}
												</span>
												{(row.question || row.native) && (
													<span className="block text-[11px] text-ink-3" lang={reference.languageCode}>
														{row.question || row.native}
													</span>
												)}
											</th>
											<td className="px-2 py-1.5 align-top">
												{phrase ? (
													<button
														type="button"
														onClick={() => void speak(phrase).catch(() => {})}
														title={`Listen to ${phrase}`}
														className="flex w-full items-start justify-between gap-2 rounded-lg px-2 py-1 text-left transition-colors hover:bg-well"
													>
														<span>
															<span
																lang={reference.languageCode}
																className={cn(
																	"block font-prose text-[15px] leading-snug",
																	highlight ? "font-semibold text-teal-2" : "font-medium text-foreground",
																)}
															>
																{label}
															</span>
															{effectiveView === "after-prep" && cell.prepExample && (
																<span
																	className="mt-0.5 block font-prose text-xs text-ink-3"
																	lang={reference.languageCode}
																>
																	{cell.prepExample}
																</span>
															)}
														</span>
														<Volume2Icon aria-hidden className="mt-1 size-3.5 shrink-0 text-ink-3" />
													</button>
												) : (
													<span className="block px-2 py-1 text-ink-3">{label}</span>
												)}
											</td>
										</tr>
									);
								})}
							</tbody>
						</table>
					</div>
				</div>
			)}

			<div className="hidden overflow-x-auto rounded-2xl border border-border bg-card sm:block">
				<table
					className={cn(
						"w-full border-collapse text-left text-sm",
						reference.columns.length >= 7 ? "min-w-[44rem]" : "min-w-[38rem]",
					)}
					data-testid="pronouns-table"
				>
					<thead>
						<tr className="border-b border-border bg-well">
							<th scope="col" className="sticky left-0 z-10 bg-well px-3 py-2.5 text-xs font-semibold text-ink-2">
								Case
							</th>
							{reference.columns.map((column) => (
								<th key={column.id} scope="col" className="px-2.5 py-2.5 align-bottom">
									<span
										className="block whitespace-nowrap font-prose text-sm font-semibold text-foreground"
										lang={reference.languageCode}
									>
										{column.label}
									</span>
									{column.english && <span className="block text-[11px] font-normal text-ink-3">{column.english}</span>}
								</th>
							))}
						</tr>
					</thead>
					<tbody className="divide-y divide-border/70">
						{reference.rows.map((row) => (
							<tr key={row.caseTag} className="hover:bg-well/40">
								<th scope="row" className="sticky left-0 z-10 bg-card px-3.5 py-2.5 align-top font-normal">
									<span className="block text-sm font-semibold text-foreground capitalize">{row.english}</span>
									{(row.question || row.native) && (
										<span className="block text-xs text-ink-3" lang={reference.languageCode}>
											{row.question || row.native}
										</span>
									)}
								</th>
								{reference.columns.map((column) => {
									const cell = row.cells[column.id] ?? { all: "—", afterPrep: null };
									const label = effectiveView === "after-prep" ? (cell.afterPrep ?? "—") : cell.all;
									const phrase = spokenText(cell, effectiveView);
									const highlight = effectiveView === "after-prep" && cell.highlightAfterPrep;
									return (
										<td key={column.id} className="px-2 py-2 align-top">
											{phrase ? (
												<button
													type="button"
													onClick={() => void speak(phrase).catch(() => {})}
													title={`Listen to ${phrase}`}
													className="group w-full rounded-lg px-1.5 py-1 text-left transition-colors hover:bg-well"
												>
													<span className="flex items-start justify-between gap-1">
														<span
															lang={reference.languageCode}
															className={cn(
																"font-prose text-[14px] leading-snug",
																highlight ? "font-semibold text-teal-2" : "font-medium text-foreground",
															)}
														>
															{label}
														</span>
														<Volume2Icon
															aria-hidden
															className="mt-0.5 size-3 shrink-0 text-ink-3 opacity-0 transition-opacity group-hover:opacity-100"
														/>
													</span>
													{effectiveView === "after-prep" && cell.prepExample && (
														<span className="mt-0.5 block font-prose text-xs text-ink-3" lang={reference.languageCode}>
															{cell.prepExample}
														</span>
													)}
												</button>
											) : (
												<span className="block px-1.5 py-1 text-ink-3">{label}</span>
											)}
										</td>
									);
								})}
							</tr>
						))}
					</tbody>
				</table>
			</div>

			{reference.notes.length > 0 && (
				<div className="q-card space-y-3 p-4 sm:p-5" data-testid="pronouns-notes">
					<h2 className="text-base font-semibold text-foreground">How to choose the form</h2>
					<dl className="grid gap-3 sm:grid-cols-2">
						{reference.notes.map((note) => (
							<div key={note.title} className="space-y-1">
								<dt className="text-sm font-semibold text-foreground">{note.title}</dt>
								<dd className="font-prose text-sm leading-relaxed text-ink-2">{note.body}</dd>
							</div>
						))}
					</dl>
				</div>
			)}
		</div>
	);
}
