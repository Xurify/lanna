"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ExternalLinkIcon, SearchIcon, Volume2Icon, XIcon } from "lucide-react";
import { speak, useActiveLanguage } from "@/components/speech";
import { CapLabel } from "@/components/ui/cap-label";
import { cn } from "@/lib/utils";
import type { GrammarLookupItem } from "@/src/core";

function genderText(gender: string | undefined): string | null {
	if (!gender) return null;
	return gender.replace(/-/g, " ");
}

function speakForm(form: string) {
	const first = form.split("/")[0]?.trim() ?? form;
	if (first) void speak(first).catch(() => {});
}

export function LookupTab({
	initialItems = [],
	initialWord,
}: {
	initialItems?: GrammarLookupItem[];
	initialWord?: string;
}) {
	const lang = useActiveLanguage();
	const langCode = lang?.code;
	const langEnglish = lang?.english ?? "target-language";
	const initialSelected =
		(initialWord ? initialItems.find((item) => item.slug === initialWord) : undefined) ?? initialItems[0] ?? null;
	const [query, setQuery] = useState(initialWord && initialSelected ? initialSelected.lemma : "");
	const [items, setItems] = useState<GrammarLookupItem[]>(initialItems);
	const [total, setTotal] = useState(initialItems.length);
	const [selected, setSelected] = useState<GrammarLookupItem | null>(initialSelected);
	const [loading, setLoading] = useState(false);
	const [error, setError] = useState("");
	const latestRequest = useRef(0);
	const skippedInitialFetch = useRef(false);

	const runSearch = useCallback(async (search: string) => {
		const request = ++latestRequest.current;
		setLoading(true);
		setError("");
		const params = new URLSearchParams({ limit: "12" });
		if (search.trim()) params.set("q", search.trim());
		try {
			const response = await fetch(`/api/grammar/lookup?${params.toString()}`);
			if (!response.ok) throw new Error(`HTTP ${response.status}`);
			const data = (await response.json()) as { items: GrammarLookupItem[]; total: number };
			if (request !== latestRequest.current) return;
			setItems(data.items);
			setTotal(data.total);
			setSelected((current) => {
				if (current && data.items.some((item) => item.slug === current.slug)) {
					return data.items.find((item) => item.slug === current.slug) ?? data.items[0] ?? null;
				}
				return data.items[0] ?? null;
			});
		} catch {
			if (request === latestRequest.current) setError("Could not search the dictionary. Try again.");
		} finally {
			if (request === latestRequest.current) setLoading(false);
		}
	}, []);

	useEffect(() => {
		if (!skippedInitialFetch.current && initialItems.length > 0 && (!query.trim() || initialWord)) {
			skippedInitialFetch.current = true;
			return;
		}
		skippedInitialFetch.current = true;
		const timer = setTimeout(() => {
			void runSearch(query);
		}, 120);
		return () => clearTimeout(timer);
	}, [query, runSearch, initialItems.length, initialWord]);

	const hasMissingNounCell =
		selected?.table.kind === "noun" && selected.table.rows.some((row) => !row.singular || !row.plural);

	return (
		<div className="mt-6 space-y-5" data-testid="grammar-lookup">
			<p className="q-line dim max-w-2xl">
				Type any {langEnglish} word, inflected form, or English meaning to see its verified forms from the dictionary.
				Accents are optional.
			</p>

			<div className="relative">
				<SearchIcon
					aria-hidden
					className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
				/>
				<input
					type="search"
					aria-label={`Look up a word in ${langEnglish}`}
					data-testid="grammar-lookup-input"
					placeholder="Search by word, form, or meaning"
					value={query}
					onChange={(event) => setQuery(event.target.value)}
					className="q-field w-full rounded-2xl py-2.5 pl-10 pr-11 font-prose text-sm [&::-webkit-search-cancel-button]:hidden"
				/>
				{query && (
					<button
						type="button"
						aria-label="Clear search"
						onClick={() => setQuery("")}
						className="absolute right-1 top-1/2 grid size-9 -translate-y-1/2 place-items-center rounded-xl text-muted-foreground hover:text-foreground"
					>
						<XIcon aria-hidden className="size-4" />
					</button>
				)}
			</div>

			{error && (
				<p role="alert" className="text-sm text-foreground">
					{error}
				</p>
			)}

			{items.length > 0 && (
				<div className="space-y-2">
					<p className="text-xs text-ink-3">
						{query.trim()
							? total > items.length
								? `Showing ${items.length} of ${total} matches`
								: `${items.length} ${items.length === 1 ? "match" : "matches"}`
							: "Common examples"}
					</p>
					<div className="flex flex-wrap gap-1.5" role="listbox" aria-label="Matching words">
						{items.map((item) => {
							const active = selected?.slug === item.slug;
							return (
								<button
									key={item.slug}
									type="button"
									role="option"
									aria-selected={active}
									data-testid={`lookup-match-${item.slug}`}
									onClick={() => setSelected(item)}
									className={cn(
										"rounded-xl px-3 py-1.5 text-sm transition-colors q-hit",
										active
											? "bg-teal-wash font-semibold text-foreground shadow-[inset_0_0_0_1.5px_var(--q-teal)]"
											: "bg-card text-foreground shadow-[inset_0_0_0_1px_var(--q-line)] hover:bg-well",
									)}
								>
									<span className="font-prose" lang={langCode}>
										{item.lemma}
									</span>
									{item.match?.kind === "form" && item.match.via && (
										<span className="ml-1.5 text-xs text-ink-3" lang={langCode}>
											({item.match.via})
										</span>
									)}
								</button>
							);
						})}
					</div>
				</div>
			)}

			{!loading && items.length === 0 && query.trim() && (
				<div className="q-card p-5" data-testid="grammar-lookup-empty">
					<p className="text-base font-semibold text-foreground">No word found for “{query.trim()}”</p>
					<p className="mt-1 text-sm text-ink-3">
						Try the dictionary form, another ending, or the English meaning. Accents are optional.
					</p>
				</div>
			)}

			{selected && (
				<div className="q-card space-y-5 p-5" data-testid="grammar-lookup-card">
					<div className="flex flex-wrap items-start justify-between gap-3">
						<div className="flex items-start gap-2.5">
							<button
								type="button"
								onClick={() => void speak(selected.lemma).catch(() => {})}
								aria-label={`Say ${selected.lemma}`}
								title="Play pronunciation"
								className="mt-0.5 grid size-9 shrink-0 place-items-center rounded-full bg-accent/80 text-foreground transition-colors hover:bg-well-2"
							>
								<Volume2Icon aria-hidden className="size-4" strokeWidth={1.6} />
							</button>
							<div>
								<div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
									<h2 className="font-prose text-2xl font-semibold text-foreground" lang={langCode}>
										{selected.lemma}
									</h2>
									{[selected.pos, genderText(selected.gender), selected.rank ? `#${selected.rank}` : null]
										.filter(Boolean)
										.map((tag) => (
											<span key={tag} className="text-xs text-ink-3">
												{tag}
											</span>
										))}
								</div>
								<p className="mt-0.5 font-prose text-base text-ink-2">{selected.gloss}</p>
							</div>
						</div>

						<div className="flex flex-wrap items-center gap-3 text-xs text-ink-3">
							<Link
								href={`/words?search=${encodeURIComponent(selected.lemma)}`}
								className="font-semibold text-teal-2 underline decoration-teal-line underline-offset-4 hover:text-teal"
							>
								Open in Words
							</Link>
							{selected.referenceUrl && selected.referenceLabel && (
								<a
									href={selected.referenceUrl}
									target="_blank"
									rel="noreferrer"
									className="inline-flex items-center gap-1 font-semibold text-ink-2 hover:text-foreground hover:underline"
								>
									<CapLabel>{selected.referenceLabel}</CapLabel>
									<ExternalLinkIcon aria-hidden className="size-3" />
								</a>
							)}
						</div>
					</div>

					{selected.table.kind === "noun" && (
						<div className="space-y-3">
							<div className="overflow-x-auto rounded-xl border border-border">
								<table className="w-full border-collapse text-left text-sm" data-testid="lookup-declension-table">
									<thead>
										<tr className="border-b border-border bg-well text-xs font-semibold text-ink-2">
											<th scope="col" className="px-2.5 py-2 sm:px-3.5">
												Case
											</th>
											<th scope="col" className="px-2.5 py-2 sm:px-3.5">
												Singular
											</th>
											<th scope="col" className="px-2.5 py-2 sm:px-3.5">
												Plural
											</th>
										</tr>
									</thead>
									<tbody className="divide-y divide-border/70">
										{selected.table.rows.map((row) => (
											<tr key={row.caseTag} className="hover:bg-well/40">
												<th scope="row" className="px-2.5 py-2 font-normal sm:px-3.5">
													<span className="block font-semibold text-foreground capitalize">{row.english}</span>
													{row.native && (
														<span className="block text-xs text-ink-3" lang={langCode}>
															{row.native}
														</span>
													)}
												</th>
												<FormCell value={row.singular} langCode={langCode} />
												<FormCell value={row.plural} langCode={langCode} />
											</tr>
										))}
									</tbody>
								</table>
							</div>
							{selected.table.otherForms.length > 0 && (
								<div className="space-y-1.5">
									<p className="text-xs font-semibold text-ink-2">Other dictionary forms</p>
									<FormPillList forms={selected.table.otherForms} langCode={langCode} />
								</div>
							)}
							{hasMissingNounCell && (
								<p className="text-xs text-ink-3">
									A dash means that form is not stored in the local dictionary yet, so Lanna leaves it blank rather than
									guessing.
								</p>
							)}
						</div>
					)}

					{selected.table.kind === "adjective" && (
						<div className="space-y-3">
							<div className="overflow-x-auto rounded-xl border border-border">
								<table
									className="w-full min-w-[32rem] border-collapse text-left text-sm"
									data-testid="lookup-declension-table"
								>
									<thead>
										<tr className="border-b border-border bg-well/60 text-xs font-semibold text-ink-2">
											<th scope="col" className="px-3 py-2">
												Case
											</th>
											<th scope="col" className="px-3 py-2">
												Masculine
											</th>
											<th scope="col" className="px-3 py-2">
												Feminine
											</th>
											<th scope="col" className="px-3 py-2">
												Neuter
											</th>
											<th scope="col" className="px-3 py-2">
												Plural
											</th>
										</tr>
									</thead>
									<tbody className="divide-y divide-border/70">
										{selected.table.rows.map((row) => (
											<tr key={row.caseTag} className="hover:bg-well/40">
												<th scope="row" className="px-3 py-2 font-semibold text-foreground capitalize">
													{row.english}
												</th>
												<FormCell value={row.masculine} langCode={langCode} />
												<FormCell value={row.feminine} langCode={langCode} />
												<FormCell value={row.neuter} langCode={langCode} />
												<FormCell value={row.plural} langCode={langCode} />
											</tr>
										))}
									</tbody>
								</table>
							</div>
							{selected.table.otherForms.length > 0 && (
								<div className="space-y-1.5">
									<p className="text-xs font-semibold text-ink-2">Other dictionary forms</p>
									<FormPillList forms={selected.table.otherForms} langCode={langCode} />
								</div>
							)}
						</div>
					)}

					{selected.table.kind === "forms" && (
						<div className="space-y-2">
							<p className="text-xs font-semibold text-ink-2">Dictionary forms</p>
							{selected.table.forms.length > 0 ? (
								<FormPillList forms={selected.table.forms} langCode={langCode} />
							) : (
								<p className="text-sm text-ink-3">This word does not change form, or no forms are listed yet.</p>
							)}
						</div>
					)}

					{selected.examples.length > 0 && (
						<div className="space-y-2 border-t border-border/70 pt-4">
							<p className="text-xs font-semibold text-ink-2">In sentences</p>
							<ul className="space-y-2">
								{selected.examples.map((example) => (
									<li key={example.text} className="flex items-start gap-2">
										<button
											type="button"
											onClick={() => void speak(example.text).catch(() => {})}
											aria-label={`Play ${example.text}`}
											className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-full text-ink-3 transition-colors hover:bg-well hover:text-foreground"
										>
											<Volume2Icon aria-hidden className="size-3.5" />
										</button>
										<div>
											<p className="font-prose text-sm font-medium text-foreground" lang={langCode}>
												{example.text}
											</p>
											{example.en && <p className="font-prose text-xs text-ink-3">{example.en}</p>}
										</div>
									</li>
								))}
							</ul>
						</div>
					)}
				</div>
			)}
		</div>
	);
}

function FormCell({ value, langCode }: { value: string | null; langCode?: string }) {
	if (!value) {
		return <td className="px-2.5 py-2 text-ink-3 sm:px-3.5">—</td>;
	}
	return (
		<td className="px-1.5 py-1.5 sm:px-2">
			<button
				type="button"
				onClick={() => speakForm(value)}
				title={`Listen to ${value}`}
				className="rounded-lg px-1.5 py-0.5 text-left font-prose text-[15px] font-medium text-foreground transition-colors hover:bg-well"
				lang={langCode}
			>
				{value}
			</button>
		</td>
	);
}

function FormPillList({ forms, langCode }: { forms: readonly string[]; langCode?: string }) {
	return (
		<div className="flex flex-wrap gap-1.5">
			{forms.map((form) => (
				<button
					key={form}
					type="button"
					onClick={() => speakForm(form)}
					className="rounded-lg bg-accent/60 px-2.5 py-1 font-prose text-sm text-foreground transition-colors hover:bg-well"
					lang={langCode}
				>
					{form}
				</button>
			))}
		</div>
	);
}
