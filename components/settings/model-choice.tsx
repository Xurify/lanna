"use client";

import { modelName, priceLabel, providerLabel } from "@/components/model-names";
import { thinkingLabel } from "@/components/thinking-default";
import { Picker } from "@/components/ui/picker";
import { formatTokens } from "@/components/usage-format";
import {
	defaultThinkingLevel,
	subscriptionLabel,
	type ModelCatalogEntry,
	type ModelChoice,
	type ModelRef,
	type ModelSlotName,
} from "@/src/core";
import { ProviderIcon } from "./provider-icons.tsx";

export const SLOTS: Record<ModelSlotName, { label: string; hint: string }> = {
	strong: { label: "Strong", hint: "Your tutor in Ask." },
	cheap: { label: "Cheap", hint: "Everything else: stories, Why?, feedback and practice." },
	vision: {
		label: "Pictures and PDFs",
		hint: "Optional. Left empty, Lanna uses Strong or Cheap, whichever can see pictures.",
	},
};

function idOf({ provider, id }: ModelRef): string {
	return `${provider}:${id}`;
}

function ModelLine({ model }: { model: ModelCatalogEntry }) {
	const subscription = subscriptionLabel(idOf(model));
	return (
		<span className="flex items-center gap-2.5">
			<ProviderIcon provider={model.provider} className="size-4" />
			<span className="min-w-0 flex-1">
				<span className="block truncate font-medium">{model.name}</span>
				<span className="block truncate text-xs text-ink-2">
					{subscription ? `${subscription} (subscription)` : providerLabel(model.provider)}
				</span>
			</span>
			<span className="shrink-0 text-end text-xs text-ink-2 tabular-nums">
				<span className="block">{subscription ? "In your plan" : priceLabel(model.cost)}</span>
				<span className="block">{formatTokens(model.contextWindow)} context</span>
			</span>
		</span>
	);
}

export function ModelChoiceRow({
	slot,
	choice,
	catalog,
	onChange,
}: {
	slot: ModelSlotName;
	choice: ModelChoice | undefined;
	catalog: readonly ModelCatalogEntry[] | undefined;
	onChange: (next: ModelChoice | undefined) => void;
}) {
	const { label, hint } = SLOTS[slot];
	const model = choice && catalog?.find((entry) => idOf(entry) === idOf(choice.model));
	const levels = model?.supportedLevels ?? [];
	const level = choice?.thinkingLevel && levels.includes(choice.thinkingLevel) ? choice.thinkingLevel : undefined;
	return (
		<div className="flex flex-col gap-3 rounded-lg bg-well px-4 py-3" data-testid={`model-choice-${slot}`}>
			<div className="flex items-start justify-between gap-4">
				<div className="min-w-0">
					<p className="font-ui text-sm font-medium text-pretty text-foreground">{label}</p>
					<p className="mt-0.5 text-xs leading-relaxed text-pretty text-ink-2">{hint}</p>
				</div>
				{slot === "vision" && choice && (
					<button
						type="button"
						onClick={() => onChange(undefined)}
						className="q-hit shrink-0 text-xs font-medium text-teal-2 underline-offset-2 hover:underline"
						data-testid="model-choice-vision-clear"
					>
						Clear
					</button>
				)}
			</div>
			<div className="flex gap-2 max-sm:flex-col">
				<Picker
					label={`${label} model`}
					testid={`model-${slot}`}
					className="sm:flex-1"
					menuClass="w-96 max-w-[calc(100vw-1rem)]"
					items={slot === "vision" ? catalog?.filter(({ input }) => input.includes("image")) : catalog}
					idOf={idOf}
					chosenId={choice && idOf(choice.model)}
					search={{
						placeholder: "Search models",
						textsOf: ({ name, id, provider }) => [name, id, providerLabel(provider)],
					}}
					trigger={choice ? modelName(catalog, choice.model.provider, choice.model.id) : "Choose a model"}
					onPick={({ provider, id, supportedLevels }) => {
						const kept = choice?.thinkingLevel;
						const thinkingLevel = kept && supportedLevels.includes(kept) ? kept : defaultThinkingLevel(supportedLevels);
						onChange({ model: { provider, id }, thinkingLevel });
					}}
				>
					{(entry) => <ModelLine model={entry} />}
				</Picker>
				<Picker
					label={`${label} thinking`}
					testid={`thinking-${slot}`}
					className="w-40 max-sm:w-full"
					items={levels}
					idOf={String}
					chosenId={level ?? defaultThinkingLevel(levels)}
					disabled={!choice || levels.length < 2}
					trigger={model ? `Thinks: ${thinkingLabel(level ?? defaultThinkingLevel(levels))}` : "Thinking"}
					onPick={(thinkingLevel) => choice && onChange({ ...choice, thinkingLevel })}
				>
					{thinkingLabel}
				</Picker>
			</div>
		</div>
	);
}
