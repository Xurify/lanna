"use client";

import type { ReactNode } from "react";

export function ComposerActions({ setup }: { setup?: ReactNode }) {
	if (!setup) return null;
	return (
		<div className="relative h-0">
			<div
				data-testid="composer-actions"
				className="pointer-events-auto absolute inset-x-0 bottom-2 flex flex-wrap items-center justify-center gap-2"
			>
				{setup}
			</div>
		</div>
	);
}
