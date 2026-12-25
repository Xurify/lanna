"use client";

import { useModelCatalog } from "@/components/model-catalog-hook";
import { classifyKeys, type ProviderKeyInfo } from "@/components/settings/classify-keys";
import { Button } from "@/components/ui/button";
import type { AuthKeyStatus, ModelCatalogResponse } from "@/src/core";

export function hasProviderKey(
	statuses: readonly AuthKeyStatus[],
	providers: readonly ProviderKeyInfo[] | undefined,
): boolean {
	return classifyKeys(statuses, providers).providerRows.some((key) => key.present && !key.disabled);
}

export function strongKeyless(catalog: ModelCatalogResponse | undefined): boolean {
	const provider = catalog?.slots.strong?.model.provider;
	if (!provider) return false;
	return !catalog.providers.some((candidate) => candidate.id === provider && candidate.keyPresent);
}

export function useZeroKeys(): boolean {
	const { catalog } = useModelCatalog();
	return catalog?.providers.every((provider) => !provider.keyPresent) ?? false;
}

export function useStrongKeyless(): boolean {
	return strongKeyless(useModelCatalog().catalog);
}

export function AddKeyButton({ onOpen }: { onOpen: () => void }) {
	return (
		<Button variant="accent-soft" size="sm" data-testid="setup-cta" onClick={onOpen} className="rounded-full">
			Add an AI key
		</Button>
	);
}
