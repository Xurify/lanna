"use client";

import { useEffect, useRef, useState } from "react";
import { CheckIcon } from "lucide-react";
import type { ModelCatalogEntry } from "@/src/core";
import { belongsToLayoutAccent, fuzzyScore, subscriptionLabel } from "@/src/core";
import { formatTokens } from "@/components/usage-format";
import { thinkingLabel } from "@/components/thinking-default";
import { priceLabel, providerLabel } from "@/components/model-names";
import { cn } from "@/lib/utils";
import { ProviderIcon } from "./provider-icons.tsx";

export function MenuOption({
	highlighted = false,
	className,
	...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
	highlighted?: boolean;
}) {
	return (
		<button
			type="button"
			{...props}
			className={cn(
				"rounded-sm px-2 py-1.5 text-left transition-colors hover:bg-accent hover:text-foreground",
				highlighted && "bg-accent text-foreground ring-1 ring-inset ring-foreground/25",
				className,
			)}
		/>
	);
}

export function ModelMenuList({
	models,
	effectiveId,
	effectiveProvider,
	onPick,
	footer,
}: {
	models: ModelCatalogEntry[] | undefined;
	effectiveId: string | undefined;
	effectiveProvider?: string;
	onPick: (entry: ModelCatalogEntry) => void;
	footer?: string;
}) {
	const [query, setQuery] = useState("");
	const [menuIdx, setMenuIdx] = useState<number | null>(null);
	const searchRef = useRef<HTMLInputElement>(null);
	const listRef = useRef<HTMLUListElement>(null);

	useEffect(() => {
		searchRef.current?.focus();
	}, []);

	useEffect(() => {
		if (menuIdx === null) return;
		listRef.current?.querySelector(`[data-idx="${menuIdx}"]`)?.scrollIntoView({ block: "nearest" });
	}, [menuIdx]);

	const results = (models ?? [])
		.map((m) => ({ m, s: fuzzyScore(query, m.provider, m.id, m.name) }))
		.filter((r) => r.s !== null)
		.sort((a, b) => b.s! - a.s! || a.m.id.localeCompare(b.m.id))
		.map((r) => r.m);

	return (
		<>
			<input
				ref={searchRef}
				data-testid="model-search"
				value={query}
				onChange={(e) => {
					setQuery(e.target.value);
					setMenuIdx(null);
				}}
				onKeyDown={(event) => {
					if (belongsToLayoutAccent(event.nativeEvent)) return;
					if (event.key === "ArrowDown" || event.key === "ArrowUp") {
						event.preventDefault();
						event.stopPropagation();
						if (results.length === 0) return;
						setMenuIdx((index) =>
							event.key === "ArrowDown"
								? Math.min((index ?? -1) + 1, results.length - 1)
								: Math.max((index ?? results.length) - 1, 0),
						);
					} else if (event.key === "Enter") {
						const chosen = results[menuIdx ?? 0];
						if (chosen) {
							event.preventDefault();
							event.stopPropagation();
							onPick(chosen);
						}
					}
				}}
				placeholder="Search models…"
				className="lanna-input mb-1.5 w-full rounded-sm border bg-background px-2 py-1.5 text-foreground outline-none focus:ring-1 focus:ring-ring"
			/>
			{!models && <div className="px-2 py-3 text-center text-muted-foreground">Loading models…</div>}
			{models && results.length === 0 && (
				<div className="px-2 py-3 text-center text-muted-foreground">No models match.</div>
			)}
			<ul ref={listRef} data-testid="model-list" className="flex max-h-72 flex-col overflow-y-auto px-1">
				{results.map((m, i) => (
					<li key={`${m.provider}/${m.id}`}>
						<MenuOption
							data-testid={`model-option-${m.id.replace(/[^a-z0-9-]/gi, "_")}`}
							data-idx={i}
							onClick={() => onPick(m)}
							highlighted={i === menuIdx}
							className="flex w-full flex-col gap-0.5 outline-none"
						>
							<span className="flex items-center justify-between gap-2">
								<span
									className={`truncate ${m.id === effectiveId && m.provider === (effectiveProvider ?? m.provider) ? "text-go" : "text-card-foreground"}`}
								>
									{m.name}
								</span>
								<span
									className="shrink-0 tabular-nums text-muted-foreground"
									title={
										subscriptionLabel(`${m.provider}:${m.id}`)
											? "Subscription connection"
											: "Price per million tokens, in and out"
									}
								>
									{subscriptionLabel(`${m.provider}:${m.id}`) ?? priceLabel(m.cost)}
								</span>
							</span>
							<span className="flex items-center justify-between gap-2 text-muted-foreground">
								<span className="truncate">
									{subscriptionLabel(`${m.provider}:${m.id}`)
										? `${subscriptionLabel(`${m.provider}:${m.id}`)} (subscription)`
										: providerLabel(m.provider)}
								</span>
								<span className="shrink-0 tabular-nums">{formatTokens(m.contextWindow)} context</span>
							</span>
						</MenuOption>
					</li>
				))}
			</ul>
			{footer && <div className="mt-1 border-t px-2 pt-1.5 text-xs text-muted-foreground">{footer}</div>}
		</>
	);
}

export function ThinkingMenuList({
	levels,
	effectiveLevel,
	onPick,
	empty,
	footer,
}: {
	levels: string[];
	effectiveLevel: string | undefined;
	onPick: (level: string) => void;
	empty?: string;
	footer?: string;
}) {
	return (
		<>
			{levels.length === 0 ? (
				<div className="px-2 py-3 text-center text-muted-foreground">{empty ?? "No thinking levels."}</div>
			) : (
				levels.map((level) => (
					<MenuOption
						key={level}
						data-testid={`thinking-option-${level}`}
						onClick={() => onPick(level)}
						className="flex items-center justify-between text-card-foreground"
					>
						<span>{thinkingLabel(level)}</span>
						{level === effectiveLevel && <CheckIcon aria-hidden className="size-3.5 text-go" />}
					</MenuOption>
				))
			)}
			{footer && <div className="mt-1 border-t px-2 pt-1.5 text-xs text-muted-foreground">{footer}</div>}
		</>
	);
}

export function ProviderMenuList({
	providers,
	onPick,
}: {
	providers: { id: string; envVar: string; label: string }[];
	onPick: (provider: { id: string; envVar: string; label: string }) => void;
}) {
	const [query, setQuery] = useState("");
	const [menuIdx, setMenuIdx] = useState<number | null>(null);
	const searchRef = useRef<HTMLInputElement>(null);
	const listRef = useRef<HTMLUListElement>(null);

	useEffect(() => {
		searchRef.current?.focus();
	}, []);

	useEffect(() => {
		if (menuIdx === null) return;
		listRef.current?.querySelector(`[data-idx="${menuIdx}"]`)?.scrollIntoView({ block: "nearest" });
	}, [menuIdx]);

	const results = providers
		.map((p) => ({ p, s: fuzzyScore(query, p.id, p.envVar, p.label) }))
		.filter((r) => r.s !== null)
		.sort((a, b) => b.s! - a.s! || a.p.id.localeCompare(b.p.id))
		.map((r) => r.p);

	return (
		<>
			<input
				ref={searchRef}
				data-testid="provider-search"
				value={query}
				onChange={(e) => {
					setQuery(e.target.value);
					setMenuIdx(null);
				}}
				onKeyDown={(event) => {
					if (belongsToLayoutAccent(event.nativeEvent)) return;
					if (event.key === "ArrowDown" || event.key === "ArrowUp") {
						event.preventDefault();
						event.stopPropagation();
						if (results.length === 0) return;
						setMenuIdx((index) =>
							event.key === "ArrowDown"
								? Math.min((index ?? -1) + 1, results.length - 1)
								: Math.max((index ?? results.length) - 1, 0),
						);
					} else if (event.key === "Enter") {
						const chosen = results[menuIdx ?? 0];
						if (chosen) {
							event.preventDefault();
							event.stopPropagation();
							onPick(chosen);
						}
					}
				}}
				placeholder="Search providers…"
				className="lanna-input mb-1.5 w-full rounded-sm border bg-background px-2 py-1.5 text-foreground outline-none focus:ring-1 focus:ring-ring"
			/>
			{results.length === 0 && <div className="px-2 py-3 text-center text-muted-foreground">No providers match.</div>}
			<ul ref={listRef} data-testid="provider-list" className="flex max-h-72 flex-col overflow-y-auto px-1">
				{results.map((p, i) => (
					<li key={p.id}>
						<button
							type="button"
							data-testid={`provider-option-${p.id.replace(/[^a-z0-9-]/gi, "_")}`}
							data-idx={i}
							onClick={() => onPick(p)}
							className={`flex w-full items-center justify-between gap-3 rounded-sm px-2 py-1.5 text-left outline-none transition-colors focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-foreground/25 hover:bg-accent hover:text-foreground ${
								i === menuIdx ? "bg-accent text-foreground ring-1 ring-inset ring-foreground/25" : ""
							}`}
						>
							<span className="flex items-center gap-2 truncate text-card-foreground">
								<ProviderIcon provider={p.id} className="size-3.5" />
								{p.label}
							</span>
							<span className="shrink-0 font-mono text-[11px] text-muted-foreground">{p.envVar}</span>
						</button>
					</li>
				))}
			</ul>
		</>
	);
}

function fontMenuResults(query: string, families: string[]): Array<string | null> {
	const scored = families
		.map((f) => ({ f, s: fuzzyScore(query, f) }))
		.filter((r) => r.s !== null)
		.sort((a, b) => b.s! - a.s! || a.f.localeCompare(b.f))
		.map((r) => r.f);
	const defaultScore = fuzzyScore(query, "Geist", "default");
	if (query.trim() === "" || defaultScore !== null) return [null, ...scored];
	return scored;
}

function customFamilyFor(query: string, families: string[]): string | null {
	const trimmed = query.trim();
	if (trimmed === "") return null;
	return fontMenuResults(query, families).length === 0 ? trimmed : null;
}

export function FontMenuList({
	families,
	effectiveFamily,
	onPick,
	footer,
}: {
	families: string[] | undefined;
	effectiveFamily: string | null;
	onPick: (family: string | null) => void;
	footer?: string;
}) {
	const [query, setQuery] = useState("");
	const [menuIdx, setMenuIdx] = useState<number | null>(null);
	const searchRef = useRef<HTMLInputElement>(null);
	const listRef = useRef<HTMLUListElement>(null);

	useEffect(() => {
		searchRef.current?.focus();
	}, []);

	useEffect(() => {
		if (menuIdx === null) return;
		listRef.current?.querySelector(`[data-idx="${menuIdx}"]`)?.scrollIntoView({ block: "nearest" });
	}, [menuIdx]);

	const results = fontMenuResults(query, families ?? []);
	const customFamily = customFamilyFor(query, families ?? []);
	const walkable: Array<string | null> = customFamily !== null ? ["__custom__"] : results;

	return (
		<>
			<input
				ref={searchRef}
				data-testid="font-search"
				value={query}
				onChange={(e) => {
					setQuery(e.target.value);
					setMenuIdx(null);
				}}
				onKeyDown={(event) => {
					if (belongsToLayoutAccent(event.nativeEvent)) return;
					if (event.key === "ArrowDown" || event.key === "ArrowUp") {
						event.preventDefault();
						event.stopPropagation();
						if (walkable.length === 0) return;
						setMenuIdx((index) =>
							event.key === "ArrowDown"
								? Math.min((index ?? -1) + 1, walkable.length - 1)
								: Math.max((index ?? walkable.length) - 1, 0),
						);
					} else if (event.key === "Enter") {
						const chosen = walkable[menuIdx ?? 0];
						if (chosen !== undefined) {
							event.preventDefault();
							event.stopPropagation();
							onPick(chosen === "__custom__" ? customFamily : chosen);
						}
					}
				}}
				placeholder="Search fonts…"
				className="lanna-input mb-1.5 w-full rounded-sm border bg-background px-2 py-1.5 text-foreground outline-none focus:ring-1 focus:ring-ring"
			/>
			{!families && <div className="px-2 py-3 text-center text-muted-foreground">Loading fonts…</div>}
			<ul ref={listRef} data-testid="font-list" className="flex max-h-72 flex-col overflow-y-auto px-1">
				{families &&
					results.map((family, i) => {
						const isDefault = family === null;
						const effective = isDefault ? effectiveFamily === null : family === effectiveFamily;
						return (
							<li key={family ?? "__default"}>
								<MenuOption
									data-testid={isDefault ? "font-option-default" : `font-option-${family.replace(/[^a-z0-9-]/gi, "_")}`}
									data-idx={i}
									onClick={() => onPick(family)}
									highlighted={i === menuIdx}
									className="flex w-full items-center justify-between gap-3 outline-none"
									aria-current={effective ? "true" : undefined}
								>
									<span className="truncate text-card-foreground">{family ?? "Geist"}</span>
									<span className="shrink-0 text-muted-foreground">
										{isDefault && "default"}
										{effective && <CheckIcon aria-hidden className={cn("size-3.5 text-go", isDefault && "ml-1")} />}
									</span>
								</MenuOption>
							</li>
						);
					})}
				{families && customFamily !== null && (
					<li>
						<MenuOption
							data-testid="font-option-custom"
							data-idx={0}
							onClick={() => onPick(customFamily)}
							highlighted={menuIdx === 0}
							className="flex w-full items-center justify-between gap-3 outline-none"
						>
							<span className="truncate text-card-foreground">Use “{customFamily}”</span>
							<span className="shrink-0 text-muted-foreground">custom</span>
						</MenuOption>
					</li>
				)}
			</ul>
			{footer && <div className="px-2 pt-1.5 text-xs text-muted-foreground">{footer}</div>}
		</>
	);
}
