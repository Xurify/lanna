"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
	belongsToLayoutAccent,
	subscriptionLabels,
	subscriptionLabel,
	type SessionPricing,
	type TurnUsage,
} from "@/src/core";
import { formatTokens, formatUsd, planCostLabel } from "@/components/usage-format";
import { stampModelLabel } from "@/components/model-names";
import { ModelControl, catalogLimits, useModelCatalog } from "@/components/model-picker";

export function formatContextMeasurement(tokens: number | null, limit: number | null): string {
	const numerator = tokens === null ? "?" : formatTokens(tokens);
	return limit === null ? numerator : `${numerator} / ${formatTokens(limit)}`;
}

export function StatsBar({
	turns,
	contextTokens = null,
	pricing,
	dictationSlot,
	chatId,
	leadingSlot,
}: {
	turns: TurnUsage[];
	contextTokens?: number | null;
	pricing?: SessionPricing;
	chatId?: string;
	dictationSlot?: ReactNode;
	leadingSlot?: ReactNode;
}) {
	const [open, setOpen] = useState(false);
	const [selectedModel, setSelectedModel] = useState<string | undefined>();
	const barRef = useRef<HTMLDivElement>(null);
	useEffect(() => {
		if (!open) return;
		const onPointerDown = (e: PointerEvent) => {
			if (barRef.current && !barRef.current.contains(e.target as Node)) setOpen(false);
		};
		const onKeyDown = (event: KeyboardEvent) => {
			if (belongsToLayoutAccent(event)) return;
			if (event.key === "Escape") {
				event.preventDefault();
				event.stopPropagation();
				setOpen(false);
			}
		};
		document.addEventListener("pointerdown", onPointerDown);
		document.addEventListener("keydown", onKeyDown);
		return () => {
			document.removeEventListener("pointerdown", onPointerDown);
			document.removeEventListener("keydown", onKeyDown);
		};
	}, [open]);
	const { catalog } = useModelCatalog();
	const limits = useMemo(() => (catalog ? catalogLimits(catalog) : undefined), [catalog]);
	const limit = selectedModel ? (limits?.get(selectedModel) ?? null) : null;
	const contextLabel = formatContextMeasurement(contextTokens, limit);
	const { cost = 0, unpriced = turns.length, subscription = 0 } = pricing ?? {};
	const pricedCount = turns.length - unpriced - subscription;
	const providers = pricing?.subscriptionProviders ?? subscriptionLabels(turns.map((turn) => turn.model));
	const costLabel = planCostLabel(pricedCount > 0 ? cost : null, providers);

	return (
		<div
			data-testid="stats-bar"
			// A pointer-events-none ancestor blocks clicks on its children unless they set pointer-events-auto.
			className="pointer-events-auto relative flex flex-wrap items-center justify-between gap-x-3 gap-y-2 px-3 pt-2 text-xs text-muted-foreground"
		>
			{leadingSlot}
			{(chatId || turns.length > 0) && (
				<div ref={barRef} className="relative">
					<button
						type="button"
						onClick={() => setOpen((o) => !o)}
						aria-expanded={open}
						data-testid="stats-summary"
						className="flex items-center gap-1.5 tabular-nums transition-colors hover:text-foreground"
					>
						<span data-testid="stats-context">{contextLabel}</span>
						<span aria-hidden>·</span>
						<span data-testid="stats-cost">{costLabel}</span>
					</button>
					{open && (
						<div
							data-testid="stats-detail"
							className="absolute bottom-full left-1/2 z-40 mb-1.5 w-72 -translate-x-1/2 rounded-xl border bg-card p-3 text-xs shadow-xl"
						>
							<div className="mb-2 text-xs font-medium text-muted-foreground">Session stats</div>
							<div className="flex flex-col gap-1 text-muted-foreground">
								<div className="flex justify-between gap-2">
									<span>Context (last call)</span>
									<span className="tabular-nums text-card-foreground">{contextLabel}</span>
								</div>
								<div className="flex justify-between gap-2">
									<span>{subscription ? "Usage" : "Total cost"}</span>
									<span className="tabular-nums text-card-foreground">{costLabel}</span>
								</div>
								{providers.includes("ChatGPT") && (
									<a
										href="https://chatgpt.com/settings/usage"
										target="_blank"
										rel="noreferrer"
										className="underline underline-offset-2"
									>
										Manage ChatGPT usage
									</a>
								)}
								{unpriced > 0 && (
									<div className="flex justify-between gap-2">
										<span>Unpriced turns</span>
										<span className="tabular-nums text-card-foreground">{unpriced}</span>
									</div>
								)}
							</div>
							{turns.length > 0 && (
								<>
									<div className="mb-1 mt-2.5 border-t pt-2 text-xs font-medium text-muted-foreground">Turns</div>
									<ul className="flex max-h-56 flex-col gap-1 overflow-y-auto">
										{turns.map((turn, i) => {
											const c = pricing?.turnCosts[turn.id] ?? null;
											return (
												<li key={`${turn.messageId}-${i}`} className="flex items-center justify-between gap-2">
													<span className="truncate text-muted-foreground">
														#{i + 1} · {stampModelLabel(catalog?.models, turn.model)}
													</span>
													<span className="flex shrink-0 items-center gap-2 tabular-nums text-card-foreground">
														<span className="text-muted-foreground">{turn.steps.length} steps</span>
														<span>{subscriptionLabel(turn.model) ?? (c === null ? "—" : formatUsd(c))}</span>
													</span>
												</li>
											);
										})}
									</ul>
								</>
							)}
						</div>
					)}
				</div>
			)}
			{dictationSlot && (
				<div className="flex shrink-0 items-center justify-start sm:min-w-0 sm:flex-1">{dictationSlot}</div>
			)}
			<ModelControl chatId={chatId} onModelChange={setSelectedModel} />
		</div>
	);
}
