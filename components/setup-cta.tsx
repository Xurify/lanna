"use client";

import { useModelCatalog } from "@/components/model-catalog-hook";
import { Button } from "@/components/ui/button";
import type { ModelCatalogResponse } from "@/src/core";

export function strongKeyless(catalog: ModelCatalogResponse | undefined): boolean {
	const provider = catalog?.slots.strong?.model.provider;
	return provider !== undefined && !catalog?.providers.some(({ id, keyPresent }) => id === provider && keyPresent);
}

export function useStrongKeyless(): boolean {
	return strongKeyless(useModelCatalog().catalog);
}

export function useZeroKeys(): boolean {
	return useModelCatalog().catalog?.providers.every(({ keyPresent }) => !keyPresent) ?? false;
}

export function AddKeyButton({ onOpen }: { onOpen: () => void }) {
	return (
		<Button variant="outline" size="sm" data-testid="setup-cta" onClick={onOpen}>
			Add an AI key
		</Button>
	);
}
