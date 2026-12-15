"use client";

import { useCallback, useEffect, useState } from "react";
import type { ModelCatalogResponse } from "@/src/core";
import { onSettingsSaved } from "@/components/settings-signal";

let catalogCache: ModelCatalogResponse | undefined;
let catalogInflight: Promise<void> | undefined;
let catalogGeneration = 0;
let stopCatalogSignals: (() => void) | undefined;
const catalogReaders = new Set<() => void>();

const publishCatalog = () => {
	for (const reader of catalogReaders) reader();
};

function fetchCatalog(revalidate = false): void {
	if (revalidate) {
		catalogGeneration++;
		catalogInflight = undefined;
	}
	if (catalogInflight) return;
	const generation = catalogGeneration;
	catalogInflight = fetch("/api/models")
		.then((response) => {
			if (!response.ok) throw new Error(`catalog request failed: ${response.status}`);
			return response.json() as Promise<ModelCatalogResponse>;
		})
		.then((catalog) => {
			if (generation === catalogGeneration) {
				catalogCache = catalog;
				publishCatalog();
			}
		})
		.catch(() => {})
		.finally(() => {
			if (generation === catalogGeneration) catalogInflight = undefined;
		});
}

export function useModelCatalog(): { catalog: ModelCatalogResponse | undefined; refresh: () => void } {
	const [catalog, setCatalog] = useState(catalogCache);
	useEffect(() => {
		const first = catalogReaders.size === 0;
		const read = () => setCatalog(catalogCache);
		catalogReaders.add(read);
		if (first) {
			stopCatalogSignals = onSettingsSaved((section) => {
				if (section === "keys") {
					catalogGeneration++;
					catalogInflight = undefined;
					catalogCache = undefined;
					publishCatalog();
					fetchCatalog();
				} else if (section === "models") fetchCatalog(true);
			});
			fetchCatalog(true);
		} else fetchCatalog();
		read();
		return () => {
			catalogReaders.delete(read);
			if (!catalogReaders.size) {
				stopCatalogSignals?.();
				stopCatalogSignals = undefined;
			}
		};
	}, []);
	const refresh = useCallback(() => fetchCatalog(true), []);
	return { catalog, refresh };
}
