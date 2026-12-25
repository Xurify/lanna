"use client";

import { Button } from "@/components/ui/button";
import { useDesktopUpdate } from "@/components/use-desktop-update";

export default function UpdateBanner() {
	const { update } = useDesktopUpdate();
	if (update?.status !== "downloaded") return null;
	return (
		<div
			role="status"
			data-testid="update-banner"
			className="lanna-toast-in fixed inset-e-4 bottom-4 z-50 flex items-center gap-4 rounded-lg bg-card px-4 py-3 shadow-raise-hi"
		>
			<p className="text-sm text-pretty text-ink-2">
				<span className="block font-medium text-foreground">Lanna {update.version ?? "update"} is ready</span>
				Restart to finish installing it.
			</p>
			<Button size="sm" onClick={() => window.lanna?.installUpdate?.()}>
				Restart
			</Button>
		</div>
	);
}
