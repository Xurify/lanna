"use client";

import { useEffect, useState } from "react";
import type { UpdateState } from "@/components/settings/update-settings.tsx";

export default function UpdateBanner() {
	const [ready, setReady] = useState<UpdateState | null>(null);

	useEffect(() => {
		const lanna = window.lanna;
		if (!lanna) return;
		let alive = true;
		let revision = -1;
		const accept = (next: UpdateState) => {
			if (!alive || next.revision < revision) return;
			revision = next.revision;
			setReady(next);
		};
		const off = lanna.onUpdateStatus?.(accept);
		void lanna
			.getUpdateState?.()
			.then(accept)
			.catch(() => {});
		return () => {
			alive = false;
			off?.();
		};
	}, []);

	if (ready?.status !== "downloaded") return null;
	return (
		<div
			data-testid="update-banner"
			className="lanna-toast-in fixed right-4 bottom-4 z-50 flex items-center gap-3 rounded-lg bg-card px-4 py-3 shadow-raise-hi"
		>
			<div className="text-sm">
				<span className="font-medium">Lanna {ready.version ?? "update"} is ready</span>
				<span className="text-muted-foreground"> — restart to finish installing.</span>
			</div>
			<button
				type="button"
				onClick={() => window.lanna?.installUpdate?.()}
				className="lanna-press rounded-md bg-accent px-3 py-1.5 text-sm font-medium transition-colors hover:bg-well-2"
			>
				Restart
			</button>
		</div>
	);
}
