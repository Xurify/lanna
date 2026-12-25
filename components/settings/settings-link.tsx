"use client";

import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { useSettingsDialog } from "@/components/settings/settings-context";
import { useZeroKeys } from "@/components/setup-cta";

export function SettingsLink({
	keys = false,
	className,
	children,
}: {
	keys?: boolean;
	className?: string;
	children: ReactNode;
}) {
	const { open } = useSettingsDialog();
	const zeroKeys = useZeroKeys();
	return (
		<button type="button" onClick={() => open(keys || zeroKeys ? "keys" : "ai")} className={cn("q-hit", className)}>
			{children}
		</button>
	);
}
