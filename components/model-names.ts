import { PROVIDER_KEYS, type ModelCatalogEntry } from "@/src/core";

function plainModelName(id: string): string {
	const afterSlash = id.slice(id.lastIndexOf("/") + 1);
	return afterSlash.replace(/-\d{4,}$/, "");
}

export function providerLabel(id: string): string {
	return PROVIDER_KEYS.find((p) => p.id === id)?.label ?? id;
}

export function priceLabel(cost: ModelCatalogEntry["cost"]): string {
	return `$${cost.input.toFixed(2)} in · $${cost.output.toFixed(2)} out`;
}

export function modelName(
	catalog: readonly ModelCatalogEntry[] | null | undefined,
	provider: string | undefined,
	id: string,
): string {
	const entry = catalog?.find((m) => m.id === id && (provider === undefined || m.provider === provider));
	return entry?.name ?? plainModelName(id.slice(id.indexOf(":") + 1));
}
