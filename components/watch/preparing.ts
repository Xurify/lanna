"use client";

import { createContext, useContext } from "react";

export const PreparingContext = createContext<ReadonlySet<string>>(new Set());

export function usePreparing(id: string): boolean {
	return useContext(PreparingContext).has(id);
}
