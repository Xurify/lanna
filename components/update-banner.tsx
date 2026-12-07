"use client";

/**
 * The auto-update banner (Wave C, owner 2026-10-10: silent download +
 * restart-banner UX). The shell pushes "lanna:update-status" once a staged
 * update exists (electron/main.cjs update-downloaded). Snapshot retrieval
 * also covers a late load. The card offers Restart alongside Settings.
 * Browser builds have no window.lanna and never see a push: renders null.
 *
 * No dismiss: a downloaded update installs on quit anyway
 * (autoInstallOnAppQuit); the banner is a courtesy, not a gate.
 */

import { useUpdateState } from "@/components/settings/update-settings.tsx";

export default function UpdateBanner() {
	const { state: ready } = useUpdateState();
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
