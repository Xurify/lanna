"use client";

import type { AuthKeyStatus } from "@/src/core";
import { classifyKeys, type ProviderKeyInfo } from "@/components/settings/classify-keys";
import { useModelCatalog } from "@/components/model-catalog-hook";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { ModelCatalogResponse } from "@/src/core";

export function hasProviderKey(
	statuses: readonly AuthKeyStatus[],
	providers: readonly ProviderKeyInfo[] | undefined,
): boolean {
	return classifyKeys(statuses, providers).providerRows.some((s) => s.present && !s.disabled);
}

export function useZeroKeys(): boolean {
	const { catalog } = useModelCatalog();
	return catalog ? !catalog.providers.some((provider) => provider.keyPresent) : false;
}

export function ZeroKeysPill({ onOpen, inline = false }: { onOpen: () => void; inline?: boolean }) {
	const button = (
		<button
			type="button"
			data-testid="setup-cta-keys"
			onClick={onOpen}
			className={cn(
				buttonVariants({ variant: "accent-soft", size: "sm" }),
				"cursor-pointer rounded-full font-ui font-semibold",
			)}
		>
			Add an AI key
		</button>
	);
	return inline ? (
		button
	) : (
		<div className="relative h-0">
			<div className="pointer-events-auto absolute inset-x-0 bottom-2 flex justify-center">{button}</div>
		</div>
	);
}
export function strongKeyless(catalog: ModelCatalogResponse | undefined): boolean {
	const strong = catalog?.slots.strong;
	if (!strong) return false;
	return !catalog.providers.some((p) => p.id === strong.model.provider && p.keyPresent);
}

export function useStrongKeyless(): boolean {
	const { catalog } = useModelCatalog();
	return strongKeyless(catalog);
}
