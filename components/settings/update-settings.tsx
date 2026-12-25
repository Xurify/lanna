"use client";

import { useState } from "react";
import { BrailleSpinner } from "@/components/braille-spinner";
import { Button } from "@/components/ui/button";
import { useDesktopUpdate, type UpdateState } from "@/components/use-desktop-update";
import { SettingsRow, Toggle } from "./controls.tsx";

const VERSION = process.env.LANNA_VERSION ?? "";
const HOMEPAGE = process.env.LANNA_HOMEPAGE ?? "";
const CHECK_FAILED = "Couldn’t check for updates. Try again later.";

function progressLine({ status, version }: UpdateState): string | null {
	const named = version ? `Version ${version}` : "An update";
	const lines: Partial<Record<UpdateState["status"], string>> = {
		checking: "Checking for updates…",
		downloading: `${named} is downloading…`,
		"up-to-date": "This was the newest version at the last check.",
		downloaded: `${named} is ready. It installs when you quit Lanna.`,
		error: CHECK_FAILED,
	};
	return lines[status] ?? null;
}

export function UpdateSettings({
	autoUpdate,
	onAutoUpdateChange,
	version = VERSION,
	homepage = HOMEPAGE,
}: {
	autoUpdate: boolean;
	onAutoUpdateChange: (on: boolean) => void;
	version?: string;
	homepage?: string;
}) {
	const { update, unreachable } = useDesktopUpdate();
	const [failedAt, setFailedAt] = useState<number | null>(null);
	const updatable = update !== null && update.status !== "disabled";
	const working = update?.status === "checking" || update?.status === "downloading";
	const checkFailed = unreachable || (update !== null && failedAt === update.revision);
	const line = checkFailed && update?.status !== "downloaded" ? CHECK_FAILED : update && progressLine(update);

	const check = () => {
		setFailedAt(null);
		window.lanna?.checkForUpdates?.().catch(() => setFailedAt(update?.revision ?? null));
	};

	return (
		<>
			<SettingsRow
				label={`Version ${version || "unknown"}`}
				testid="row-version"
				hint={
					<>
						{line && (
							<span className="block" role="status" data-testid="update-status">
								{line}
							</span>
						)}
						{version && homepage && (
							<a
								href={`${homepage}/releases/tag/v${version}`}
								target="_blank"
								rel="noopener noreferrer"
								className="underline-offset-2 hover:text-foreground hover:underline"
								data-testid="release-notes"
							>
								What changed in this version
							</a>
						)}
					</>
				}
			>
				{updatable && update.status === "downloaded" && (
					<Button size="sm" data-testid="update-restart" onClick={() => window.lanna?.installUpdate?.()}>
						Restart
					</Button>
				)}
				{updatable && update.status !== "downloaded" && (
					<Button
						size="sm"
						variant="outline"
						data-testid="update-check"
						disabled={working}
						aria-busy={working}
						onClick={check}
					>
						{working && <BrailleSpinner label="Updating" />}
						Check for updates
					</Button>
				)}
			</SettingsRow>
			{updatable && (
				<SettingsRow label="Automatic updates" hint="Checks at startup and once a day." testid="row-auto-update">
					<Toggle checked={autoUpdate} label="Automatic updates" onChange={onAutoUpdateChange} />
				</SettingsRow>
			)}
		</>
	);
}
