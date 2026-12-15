"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import {
	FormDialogHeader,
	FormDialogFooter,
	formDialogBackdrop,
	formDialogBody,
	formDialogPanel,
} from "@/components/ui/form-dialog";
import { CheckIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { CountryFlag } from "@/components/ui/country-flag";
import { useBackdropDismiss } from "@/components/backdrop-dismiss";
import { addLanguage } from "@/components/switch-language";
import { thinkingLabel } from "@/components/thinking-default";
import { useHiddenLanguages } from "@/components/hidden-languages";
import { belongsToLayoutAccent } from "@/src/core";

interface CatalogRow {
	id: string;
	english: string;
	endonym: string;
	tag: string;
	ready: boolean;
	adding: boolean;
	restoreOnly?: boolean;
	writtenCourse?: boolean;
}

interface Estimate {
	slot: "strong" | "cheap" | "dictionary";
	name: string;
	level: string;
	typicalUsd: number | null;
	mostUsd: number | null;
	measured: number;
	subscription: boolean;
}

const usd = (n: number) => `$${n.toFixed(2)}`;

function priceLine(e: Estimate): string {
	if (e.slot === "dictionary") return "Free";
	if (e.subscription) return "Included in your subscription";
	if (e.typicalUsd === null || e.mostUsd === null) return "Price not known for this model";
	return `About ${usd(e.typicalUsd)}, at most ${usd(e.mostUsd)}`;
}

function basisLine(e: Estimate): string {
	if (e.slot === "dictionary") return "Plainer: rules from templates, no word themes or story world.";
	return e.measured > 0
		? `From ${e.measured} earlier ${e.measured === 1 ? "course" : "courses"} on this model.`
		: "A first guess: no course has been written on this model yet.";
}

export function AddLanguageDialog({
	onClose,
	onStarted,
	initial,
}: {
	onClose: () => void;
	onStarted: () => void;
	initial?: string;
}) {
	const [rows, setRows] = useState<CatalogRow[] | null>(null);
	const hidden = useHiddenLanguages();
	const [picked, setPicked] = useState<string | null>(initial ?? null);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const [writers, setWriters] = useState<Estimate[]>([]);
	const [writer, setWriter] = useState<Estimate["slot"]>("strong");
	const dismiss = useBackdropDismiss(onClose);

	useEffect(() => {
		let live = true;
		fetch("/api/languages")
			.then((r) => r.json() as Promise<{ languages: CatalogRow[]; writers: Estimate[] }>)
			.then((d) => {
				if (!live) return;
				setRows(d.languages);
				setWriters(d.writers);
				if (d.writers[0]) setWriter(d.writers[0].slot);
			})
			.catch(() => live && setError("Couldn't load the list of languages. Close this and try again."));
		return () => {
			live = false;
		};
	}, []);

	useEffect(() => {
		const onKey = (event: KeyboardEvent) => {
			if (belongsToLayoutAccent(event) || event.key !== "Escape") return;
			event.preventDefault();
			event.stopImmediatePropagation();
			onClose();
		};
		document.addEventListener("keydown", onKey, true);
		return () => document.removeEventListener("keydown", onKey, true);
	}, [onClose]);

	const choice = rows?.find((r) => r.id === picked) ?? null;
	const anyAdding = rows?.some((r) => r.adding) ?? false;

	const start = async () => {
		if (!choice) return;
		setBusy(true);
		setError(null);
		try {
			await addLanguage(choice.id, writer);
			onStarted();
		} catch (err) {
			setError(err instanceof Error ? err.message : String(err));
			setBusy(false);
		}
	};

	const statusOf = (r: CatalogRow) =>
		r.ready ? (
			<span className="inline-flex items-center gap-1">
				<CheckIcon className="size-3.5" />
				Added
			</span>
		) : r.adding ? (
			"Adding…"
		) : r.restoreOnly ? (
			"Removed"
		) : null;

	return createPortal(
		<div className={formDialogBackdrop} {...dismiss}>
			<div
				role="dialog"
				aria-modal="true"
				aria-labelledby="add-lang-title"
				data-testid="add-language-dialog"
				className={cn(formDialogPanel, "max-h-[min(44rem,calc(100dvh-2rem))] max-w-md")}
			>
				<FormDialogHeader id="add-lang-title" onClose={onClose}>
					Add a language
				</FormDialogHeader>
				<div className={cn(formDialogBody, "space-y-4")}>
					<p className="text-[13px] leading-relaxed text-muted-foreground">
						Lanna builds the whole course: about 3,000 common words from Wiktionary with example sentences from Tatoeba,
						then lessons, chapters, tutor sessions, goals and a story world written by your model. It runs in the
						background, so you can keep studying.
					</p>
					<div
						role="listbox"
						aria-label="Languages you can add"
						className={cn("flex flex-col gap-0.5", rows === null && "min-h-[17rem]")}
						data-testid="add-language-list"
					>
						{rows === null && !error && <p className="px-2.5 py-2 text-xs text-muted-foreground">Loading…</p>}
						{rows
							?.filter((r) => !(r.ready && hidden.includes(r.id)))
							.map((r) => {
								const unavailable = r.ready || r.adding;
								const selected = picked === r.id;
								return (
									<button
										key={r.id}
										type="button"
										role="option"
										aria-selected={selected}
										aria-disabled={unavailable}
										disabled={unavailable}
										data-testid={`add-language-${r.id}`}
										onClick={() => setPicked(r.id)}
										className={cn(
											"flex min-h-10 w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm transition-colors",
											selected
												? "bg-accent font-semibold text-foreground ring-1 ring-inset ring-primary/50"
												: "text-foreground hover:bg-accent",
											unavailable && "cursor-default text-muted-foreground hover:bg-transparent",
										)}
									>
										<CountryFlag lang={r.id} />
										<span className="truncate">{r.endonym}</span>
										<span className="truncate text-xs font-normal text-muted-foreground">({r.english})</span>
										<span className="ml-auto shrink-0 text-xs font-normal text-muted-foreground">{statusOf(r)}</span>
									</button>
								);
							})}
					</div>

					<p className="text-xs leading-relaxed text-muted-foreground">
						The sentences are never written by a model: they are real Tatoeba sentences. A model writes the lessons and
						the stories in two calls, each capped, so it cannot cost more than shown; or the app builds plainer lessons
						from the dictionary for free.
					</p>
					{choice?.writtenCourse ? (
						<p className="pb-3 text-xs leading-relaxed text-foreground" data-testid="add-language-written">
							{choice.english} comes with a course written by hand: its lessons, tutor sessions and story world ship
							with the app, so no model writes them and adding it is free.
						</p>
					) : null}
					{writers.length > 0 && !choice?.restoreOnly && !choice?.writtenCourse && (
						<div
							role="radiogroup"
							aria-label="Model that writes the course"
							className="flex flex-col gap-1 pb-3"
							data-testid="add-language-writers"
						>
							<p className="pb-1 text-xs font-semibold text-foreground">Written by</p>
							{writers.map((w) => {
								const on = w.slot === writer;
								return (
									<button
										key={w.slot}
										type="button"
										role="radio"
										aria-checked={on}
										data-testid={`add-language-writer-${w.slot}`}
										onClick={() => setWriter(w.slot)}
										className={cn(
											"flex w-full flex-col items-start justify-between gap-1 rounded-lg px-2.5 sm:flex-row sm:gap-3 py-2 text-left text-xs transition-colors",
											on
												? "bg-accent text-foreground ring-1 ring-inset ring-primary/50"
												: "text-muted-foreground hover:bg-accent",
										)}
									>
										<span className="min-w-0">
											<span className="block font-semibold">{w.name}</span>
											<span className="mt-0.5 block leading-relaxed text-muted-foreground">
												{w.slot === "dictionary" ? (
													basisLine(w)
												) : (
													<>
														{w.slot === "strong" ? "Strong" : "Cheap"} slot · {thinkingLabel(w.level)} thinking ·{" "}
														{basisLine(w)}
													</>
												)}
											</span>
										</span>
										<span className="shrink-0 tabular-nums font-semibold">{priceLine(w)}</span>
									</button>
								);
							})}
						</div>
					)}
				</div>

				<FormDialogFooter
					status={
						error && (
							<p className="text-miss" role="alert">
								{error}
							</p>
						)
					}
				>
					<button type="button" className="q-btn sec" onClick={onClose}>
						Cancel
					</button>
					<button
						type="button"
						className="q-btn primary"
						data-testid="add-language-start"
						disabled={!choice || busy || (anyAdding && !choice.restoreOnly)}
						onClick={() => void start()}
					>
						{choice?.restoreOnly
							? `Put ${choice.english} back`
							: anyAdding
								? "Another language is being added"
								: choice
									? `Add ${choice.english}`
									: "Pick a language"}
					</button>
				</FormDialogFooter>
			</div>
		</div>,
		document.body,
	);
}
