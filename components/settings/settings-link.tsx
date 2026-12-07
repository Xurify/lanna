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
		<button
			type="button"
			onClick={() => open(keys || zeroKeys ? "keys" : "ai")}
			className={cn("pointer-coarse:inline-flex pointer-coarse:min-h-11 pointer-coarse:items-center", className)}
		>
			{children}
		</button>
	);
}
